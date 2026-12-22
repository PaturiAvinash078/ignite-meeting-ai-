from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session

from app.api.router import api_router
from app.api.routes.meetings import summarize_uploaded_meeting
from app.core.config import DEFAULT_DEV_SECRET, settings
from app.core.database import SessionLocal, get_db, init_db
from app.core.logging import configure_logging, get_logger
from app.schemas.meeting import MeetingResponse
from app.services.meeting_service import seed_default_meetings_if_empty

configure_logging(debug=settings.DEBUG)
logger = get_logger(__name__)

_BACKEND_DIR = Path(__file__).resolve().parents[1]
_FRONTEND_DIR = _BACKEND_DIR.parent / "frontend"


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    if settings.JWT_SECRET_KEY == DEFAULT_DEV_SECRET:
        logger.warning(
            "Using default development JWT_SECRET_KEY. Set a strong secret in .env for production."
        )
    upload_dir = Path(settings.UPLOAD_DIR)
    if not upload_dir.is_absolute():
        upload_dir = _BACKEND_DIR / settings.UPLOAD_DIR
    upload_dir.mkdir(parents=True, exist_ok=True)

    init_db()
    with SessionLocal() as db:
        seed_default_meetings_if_empty(db)

    logger.info("%s backend initialized (%s)", settings.APP_NAME, settings.ENVIRONMENT)
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        title=settings.APP_NAME,
        debug=settings.DEBUG,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(api_router, prefix=settings.API_V1_PREFIX)

    # Convenience alias matching the legacy hook in frontend JS (/api/meetings/summarize)
    @app.post("/api/meetings/summarize", response_model=MeetingResponse, include_in_schema=False)
    async def summarize_legacy_alias(
        file: UploadFile = File(...),
        title: str = Form(default=""),
        source_type: str = Form(default="Uploaded"),
        platform: str = Form(default="Clario Workspace"),
        duration: str = Form(default=""),
        save: bool = Form(default=False),
        db: Session = Depends(get_db),
    ) -> MeetingResponse:
        return await summarize_uploaded_meeting(
            file=file,
            title=title,
            source_type=source_type,
            platform=platform,
            duration=duration,
            save=save,
            db=db,
        )

    # Serve the HTML/CSS/JS frontend same-origin so auth cookies & API calls work seamlessly
    if _FRONTEND_DIR.exists():
        app.mount(
            "/",
            StaticFiles(directory=str(_FRONTEND_DIR), html=True),
            name="frontend",
        )

    return app


app = create_app()
