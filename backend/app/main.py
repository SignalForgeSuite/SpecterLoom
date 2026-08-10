"""FastAPI application factory and default ASGI application."""

from contextlib import asynccontextmanager
from collections.abc import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import models
from .api import ct, dns, health, investigations, rdap
from .config import settings
from .database import Base, engine


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    Base.metadata.create_all(bind=engine)
    yield


def create_app(*, initialize_database: bool = True) -> FastAPI:
    application = FastAPI(
        title=settings.app_name,
        lifespan=lifespan if initialize_database else None,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
    )
    application.include_router(health.router)
    application.include_router(investigations.router)
    application.include_router(dns.router)
    application.include_router(rdap.router)
    application.include_router(ct.router)
    return application


app = create_app()
