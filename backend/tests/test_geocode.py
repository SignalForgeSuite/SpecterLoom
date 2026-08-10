"""Deterministic Nominatim validation, provenance, ambiguity, and persistence tests."""
import hashlib, json
from pathlib import Path
import httpx, pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from app.api.geocode import get_geocode_adapter
from app.models import Entity, EntityType, Investigation, RelationshipEvidence
from app.services.geocode_adapter import GeocodeAdapter, GeocodeResponseError, GeocodeValidationError, normalize_coordinates
from test_api import make_client
RESULT={"place_id":100,"osm_type":"node","osm_id":4242,"lat":"32.7554881","lon":"-97.3307656","class":"amenity","type":"cafe","importance":0.8,"name":"KCL Coffee","display_name":"KCL Coffee, 100 Main Street, Fort Worth, Texas, 76102, United States","namedetails":{"name":"KCL Coffee"},"boundingbox":["32.75","32.76","-97.34","-97.32"],"address":{"house_number":"100","road":"Main Street","city":"Fort Worth","state":"Texas","postcode":"76102","country":"United States"}}
class FakeClient:
 def __init__(self,payload=None,status=200): self.payload=[RESULT] if payload is None else payload; self.status=status
 def get(self,url,params=None): return httpx.Response(self.status,json=self.payload,request=httpx.Request("GET",url,params=params))
@pytest.mark.parametrize("kind",[EntityType.BUSINESS,EntityType.ADDRESS,EntityType.PLACE])
def test_supported_entity_validation(kind): assert GeocodeAdapter.validate(kind,"  KCL Coffee  ")=="KCL Coffee"
def test_unsupported_entity_rejected():
 with pytest.raises(GeocodeValidationError): GeocodeAdapter.validate(EntityType.DOMAIN,"example.com")
@pytest.mark.parametrize("lat,lon",[("91","0"),("0","181"),("NaN","0")])
def test_invalid_coordinate_rejected(lat,lon):
 with pytest.raises(GeocodeResponseError): normalize_coordinates(lat,lon)
def seed(path:Path,kind:EntityType,value:str):
 engine=create_engine(f"sqlite:///{path}")
 with Session(engine) as session:
  inv=Investigation(name="Geo",target=value); session.add(inv); session.flush(); entity=Entity(investigation_id=inv.id,entity_type=kind,value=value,normalized_value=value.casefold()); session.add(entity); session.commit(); return inv.id,entity.id
def client_for(path,payload=None):
 client=make_client(path); client.app.dependency_overrides[get_geocode_adapter]=lambda:GeocodeAdapter(FakeClient(payload),min_interval=0); return client
@pytest.mark.parametrize("kind,value",[(EntityType.BUSINESS,"KCL Coffee"),(EntityType.PLACE,"KCL Coffee")])
def test_geocode_persists_same_case_entities_relationships_evidence_and_deduplicates(tmp_path,kind,value):
 path=tmp_path/f"{kind.value}.db"
 with make_client(path): pass
 iid,eid=seed(path,kind,value)
 with client_for(path) as client:
  endpoint=f"/investigations/{iid}/transforms/geocode"; first,second=client.post(endpoint,json={"entity_id":eid}),client.post(endpoint,json={"entity_id":eid}); detail=client.get(f"/investigations/{iid}").json()
 assert first.status_code==second.status_code==200 and first.json()["status"]=="RESOLVED"
 assert {kind.value,"ADDRESS","LOCATION"}<={item["entity_type"] for item in detail["entities"]}
 location=next(item for item in detail["entities"] if item["entity_type"]=="LOCATION"); assert location["normalized_value"]=="32.755488,-97.330766" and json.loads(location["attributes"])["latitude"]==32.755488
 expected={"GEOCODES_TO","HAS_ADDRESS"} if kind==EntityType.PLACE else {"HAS_LOCATION","LOCATED_AT","GEOCODES_TO"}; assert {item["relationship_type"] for item in detail["relationships"]}==expected
 assert len(detail["evidence"])==1; evidence=detail["evidence"][0]; assert hashlib.sha256(evidence["raw_data"].encode()).hexdigest()==evidence["sha256"] and evidence["source_name"]=="OpenStreetMap Nominatim"
 with Session(create_engine(f"sqlite:///{path}")) as session: assert len(session.scalars(select(RelationshipEvidence).where(RelationshipEvidence.evidence_id==evidence["id"])).all())==len(detail["relationships"])
def test_address_geocodes_directly_without_duplicate_address(tmp_path):
 path=tmp_path/"address.db"
 with make_client(path): pass
 value="100 Main Street, Fort Worth, Texas, 76102, United States"; iid,eid=seed(path,EntityType.ADDRESS,value)
 with client_for(path,[{**RESULT,"name":value,"namedetails":{"name":value}}]) as client: response=client.post(f"/investigations/{iid}/transforms/geocode",json={"entity_id":eid}); detail=client.get(f"/investigations/{iid}").json()
 assert response.status_code==200 and len([x for x in detail["entities"] if x["entity_type"]=="ADDRESS"])==1 and {x["relationship_type"] for x in detail["relationships"]}=={"GEOCODES_TO"}
def test_ambiguous_candidates_create_no_false_certainty(tmp_path):
 path=tmp_path/"ambiguous.db"
 with make_client(path): pass
 iid,eid=seed(path,EntityType.BUSINESS,"KCL Coffee"); second={**RESULT,"osm_id":4243,"display_name":"KCL Coffee, Another City"}
 with client_for(path,[RESULT,second]) as client: response=client.post(f"/investigations/{iid}/transforms/geocode",json={"entity_id":eid}); detail=client.get(f"/investigations/{iid}").json()
 assert response.status_code==200 and response.json()["status"]=="AMBIGUOUS" and len(response.json()["candidates"])==2 and detail["relationships"]==[] and detail["evidence"]==[]
def test_geocode_failure_preserves_existing_graph(tmp_path):
 path=tmp_path/"failure.db"
 with make_client(path): pass
 iid,eid=seed(path,EntityType.BUSINESS,"Missing")
 with client_for(path,[]) as client: failed=client.post(f"/investigations/{iid}/transforms/geocode",json={"entity_id":eid}); detail=client.get(f"/investigations/{iid}").json()
 assert failed.status_code==404 and len(detail["entities"])==1 and detail["relationships"]==[]
