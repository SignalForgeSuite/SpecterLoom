"""Controlled, deterministic image validation, metadata extraction, and persistence."""

from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, BinaryIO

import imagehash
from PIL import ExifTags, Image, UnidentifiedImageError
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models
from .dns_adapter import DNSAdapter
from .geocode_adapter import GeocodeResponseError, normalize_coordinates

MAX_IMAGE_BYTES = 25 * 1024 * 1024
# A hard pixel ceiling complements the byte limit and makes Pillow raise its
# DecompressionBombError before decoding hostile dimensions.
Image.MAX_IMAGE_PIXELS = 50_000_000
SUPPORTED_FORMATS = {"JPEG": ("image/jpeg", ".jpg"), "PNG": ("image/png", ".png"), "WEBP": ("image/webp", ".webp")}
_SAFE_NAME = re.compile(r"[^A-Za-z0-9._ -]+")


class ImageIngestError(ValueError):
    """An upload validation failure safe to return to an operator."""


def safe_filename(value: str | None) -> str:
    name = Path((value or "image").replace("\\", "/")).name
    cleaned = _SAFE_NAME.sub("_", name).strip(" .")
    return cleaned[:255] or "image"


def _ratio(value: Any) -> float:
    if hasattr(value, "numerator") and hasattr(value, "denominator"):
        return float(value.numerator) / float(value.denominator)
    if isinstance(value, (tuple, list)) and len(value) == 2:
        return float(value[0]) / float(value[1])
    return float(value)


def _coordinate(values: Any, reference: Any) -> float:
    if not isinstance(values, (tuple, list)) or len(values) != 3:
        raise ValueError("GPS coordinate is malformed")
    result = _ratio(values[0]) + _ratio(values[1]) / 60 + _ratio(values[2]) / 3600
    ref = reference.decode(errors="ignore") if isinstance(reference, bytes) else str(reference)
    if ref.upper() in {"S", "W"}: result = -result
    return result


def _json_value(value: Any) -> Any:
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace")
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    if isinstance(value, dict):
        return {str(key): _json_value(item) for key, item in value.items()}
    if isinstance(value, (tuple, list)):
        return [_json_value(item) for item in value]
    return str(value)


def extract_image(path: Path, original_name: str, byte_size: int, file_sha256: str) -> dict[str, Any]:
    try:
        with Image.open(path) as opened:
            opened.verify()
        with Image.open(path) as image:
            if image.format not in SUPPORTED_FORMATS:
                raise ImageIngestError("Supported image formats are JPEG, PNG, and WEBP")
            width, height = image.size
            if width <= 0 or height <= 0:
                raise ImageIngestError("Image dimensions are invalid")
            exif: dict[str, Any] = {}
            gps: tuple[str, float, float] | None = None
            try:
                raw_exif = image.getexif()
                for tag_id, value in raw_exif.items():
                    name = ExifTags.TAGS.get(tag_id, str(tag_id))
                    if name in {"DateTimeOriginal", "Make", "Model", "LensModel", "Software", "Orientation"}:
                        exif[name] = _json_value(value)
                gps_ifd = raw_exif.get_ifd(ExifTags.IFD.GPSInfo) if ExifTags.IFD.GPSInfo in raw_exif else {}
                named_gps = {ExifTags.GPSTAGS.get(key, str(key)): value for key, value in gps_ifd.items()}
                if named_gps:
                    exif["GPSInfo"] = _json_value(named_gps)
                    try:
                        lat = _coordinate(named_gps["GPSLatitude"], named_gps["GPSLatitudeRef"])
                        lon = _coordinate(named_gps["GPSLongitude"], named_gps["GPSLongitudeRef"])
                        gps = normalize_coordinates(lat, lon)
                    except (KeyError, TypeError, ValueError, ZeroDivisionError, GeocodeResponseError):
                        gps = None
            except (AttributeError, TypeError, ValueError, KeyError):
                exif = {}
                gps = None
            mime, _ = SUPPORTED_FORMATS[image.format]
            facts: dict[str, Any] = {
                "original_filename": original_name, "mime_type": mime, "format": image.format,
                "width": width, "height": height, "byte_size": byte_size, "sha256": file_sha256,
                "perceptual_hash": str(imagehash.phash(image.convert("RGB"))), "color_mode": image.mode,
                "exif": exif,
            }
            if "Orientation" in exif: facts["orientation"] = exif["Orientation"]
            if "DateTimeOriginal" in exif: facts["capture_timestamp"] = exif["DateTimeOriginal"]
            if gps: facts["gps"] = {"normalized": gps[0], "latitude": gps[1], "longitude": gps[2]}
            return facts
    except Image.DecompressionBombError as exc:
        raise ImageIngestError("Image exceeds safe decompression limits") from exc
    except (UnidentifiedImageError, OSError, SyntaxError) as exc:
        raise ImageIngestError("File is not a valid supported image") from exc


def _read_upload(stream: BinaryIO, destination: Path) -> tuple[int, str]:
    digest, size = hashlib.sha256(), 0
    with destination.open("xb") as output:
        while chunk := stream.read(1024 * 1024):
            size += len(chunk)
            if size > MAX_IMAGE_BYTES:
                raise ImageIngestError("Image exceeds the 25 MB upload limit")
            digest.update(chunk); output.write(chunk)
    if not size: raise ImageIngestError("Image file is empty")
    return size, digest.hexdigest()


def ingest_image(session: Session, investigation: models.Investigation, stream: BinaryIO, filename: str | None,
                 storage_root: Path, source_name: str | None = None, source_reference: str | None = None,
                 notes: str | None = None) -> tuple[models.Entity, models.Evidence, list[models.Relationship], dict[str, Any], bool]:
    storage_root.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix="upload-", dir=storage_root)
    os.close(fd); temp_path = Path(temporary); temp_path.unlink()
    stored_created = False
    try:
        size, file_hash = _read_upload(stream, temp_path)
        clean_name = safe_filename(filename)
        facts = extract_image(temp_path, clean_name, size, file_hash)
        _, suffix = SUPPORTED_FORMATS[facts["format"]]
        relative_asset = Path(str(investigation.id)) / f"{file_hash}{suffix}"
        final_path = storage_root / relative_asset
        final_path.parent.mkdir(parents=True, exist_ok=True)
        if final_path.exists():
            if hashlib.sha256(final_path.read_bytes()).hexdigest() != file_hash:
                raise ImageIngestError("Stored asset hash conflict detected")
            temp_path.unlink()
        else:
            os.replace(temp_path, final_path); stored_created = True
        facts["stored_asset_reference"] = relative_asset.as_posix()
        identity = f"sha256:{file_hash}"
        entity = session.scalar(select(models.Entity).where(models.Entity.investigation_id == investigation.id,
            models.Entity.entity_type == models.EntityType.IMAGE, models.Entity.normalized_value == identity))
        reused = entity is not None
        attributes = json.dumps(facts, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
        if entity is None:
            entity = models.Entity(investigation_id=investigation.id, entity_type=models.EntityType.IMAGE,
                value=identity, normalized_value=identity, attributes=attributes)
            session.add(entity); session.flush()
        elif not entity.attributes:
            entity.attributes = attributes

        provenance_name = (source_name or "Local Image Ingest").strip()[:255] or "Local Image Ingest"
        reference = source_reference.strip()[:4096] if source_reference and source_reference.strip() else None
        comparable = {**facts, "source_name": provenance_name, "source_reference": reference, "notes": notes or None}
        existing = next((item for item in entity.evidence if item.transform_name == "ImageIngest" and
            _same_observation(item.raw_data, comparable)), None)
        if existing is None:
            raw = {**comparable, "ingestion_timestamp": datetime.now(timezone.utc).isoformat()}
            raw_data = json.dumps(raw, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
            existing = models.Evidence(investigation_id=investigation.id, evidence_class=models.EvidenceClass.OBSERVATION,
                source_name=provenance_name, transform_name="ImageIngest", raw_data=raw_data,
                sha256=hashlib.sha256(raw_data.encode()).hexdigest())
            session.add(existing); entity.evidence.append(existing); session.flush()
        relationships: list[models.Relationship] = []
        if "gps" in facts:
            gps = facts["gps"]
            location = _entity(session, investigation.id, models.EntityType.LOCATION, gps["normalized"], gps)
            relationships.append(_relationship(session, investigation.id, entity, location, "CAPTURED_AT", existing))
        if reference:
            source = _entity(session, investigation.id, models.EntityType.SOURCE, reference, {"source_name": provenance_name, "reference": reference})
            relationships.append(_relationship(session, investigation.id, entity, source, "OBSERVED_AT", existing))
        investigation.updated_at = models.utc_now()
        session.commit(); session.refresh(entity); session.refresh(existing)
        return entity, existing, relationships, facts, reused
    except Exception:
        session.rollback()
        if stored_created and 'final_path' in locals(): final_path.unlink(missing_ok=True)
        raise
    finally:
        temp_path.unlink(missing_ok=True)


def _same_observation(raw_data: str, comparable: dict[str, Any]) -> bool:
    try:
        prior = json.loads(raw_data); prior.pop("ingestion_timestamp", None)
        return prior == comparable
    except (TypeError, ValueError): return False


def _entity(session: Session, investigation_id: int, kind: models.EntityType, value: str, attributes: dict[str, Any]) -> models.Entity:
    normalized = value if kind == models.EntityType.LOCATION else value.casefold()
    found = session.scalar(select(models.Entity).where(models.Entity.investigation_id == investigation_id,
        models.Entity.entity_type == kind, models.Entity.normalized_value == normalized))
    if found: return found
    found = models.Entity(investigation_id=investigation_id, entity_type=kind, value=value,
        normalized_value=normalized, attributes=json.dumps(attributes, sort_keys=True, separators=(",", ":")))
    session.add(found); session.flush(); return found


def _relationship(session: Session, investigation_id: int, source: models.Entity, target: models.Entity,
                  kind: str, evidence: models.Evidence) -> models.Relationship:
    item = DNSAdapter._find_or_create_relationship(session, investigation_id, source, target, kind)
    if evidence not in item.evidence: item.evidence.append(evidence)
    return item
