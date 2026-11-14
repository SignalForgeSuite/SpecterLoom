"""FastAPI application factory and default ASGI application."""

from contextlib import asynccontextmanager
from collections.abc import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import inspect, text

from . import models
from .api import aviation, vigilance, camera_atlas, broadcasts, auth, contacts, ct, dns, geocode, global_context, location_search, news_coverage, health, images, investigations, manual_entities, monitor, rdap
from .config import settings
from .database import Base, engine


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    Base.metadata.create_all(bind=engine)
    # create_all intentionally preserves local vaults; add the map-ready metadata
    # column for databases created by earlier SpecterLoom versions.
    if "attributes" not in {column["name"] for column in inspect(engine).get_columns("entities")}:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE entities ADD COLUMN attributes TEXT"))
    if "description" not in {column["name"] for column in inspect(engine).get_columns("investigations")}:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE investigations ADD COLUMN description TEXT"))
    observation_columns = {column["name"] for column in inspect(engine).get_columns("event_observations")}
    cache_columns = {
        "cached_at": "DATETIME",
        "last_successful_refresh": "DATETIME",
        "source_health_at_cache": "VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN'",
        "cache_state": "VARCHAR(16) NOT NULL DEFAULT 'CURRENT'",
    }
    with engine.begin() as connection:
        for name, definition in cache_columns.items():
            if name not in observation_columns:
                connection.execute(text(f"ALTER TABLE event_observations ADD COLUMN {name} {definition}"))
    yield


def create_app(*, initialize_database: bool = True) -> FastAPI:
    application = FastAPI(
        title=settings.app_name,
        lifespan=lifespan if initialize_database else None,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=["http://127.0.0.1:5173", "http://localhost:5173", "http://tauri.localhost"],
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
        allow_headers=["Content-Type", "Authorization"],
    )
    application.include_router(aviation.router)
    application.include_router(vigilance.router)
    application.include_router(camera_atlas.router)
    application.include_router(broadcasts.router)
    application.include_router(health.router)
    application.include_router(auth.router)
    application.include_router(investigations.router)
    application.include_router(images.router)
    application.include_router(contacts.router)
    application.include_router(manual_entities.router)
    application.include_router(dns.router)
    application.include_router(rdap.router)
    application.include_router(ct.router)
    application.include_router(geocode.router)
    application.include_router(global_context.router)
    application.include_router(location_search.router)
    application.include_router(news_coverage.router)
    application.include_router(monitor.router)
    # Vercel Services currently forwards the /api prefix to the backend service.
    # Register the same API surface under /api while preserving local desktop routes.
    for api_router in (aviation.router, vigilance.router, camera_atlas.router, broadcasts.router, health.router, auth.router, investigations.router, images.router, contacts.router,
                       manual_entities.router, dns.router, rdap.router, ct.router, geocode.router,
                       global_context.router, location_search.router, news_coverage.router, monitor.router):
        application.include_router(api_router, prefix="/api")
    return application


app = create_app()
