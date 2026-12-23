from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

from app.api.router import api_router
from app.core.config import DEFAULT_DEV_SECRET, settings
from app.core.database import init_db
from app.core.logging import configure_logging, get_logger

configure_logging(debug=settings.DEBUG)
logger = get_logger(__name__)

_ROOT_FRONTEND = Path(__file__).resolve().parents[2] / "frontend"
_BUNDLED_FRONTEND = Path(__file__).resolve().parents[1] / "static_frontend"
FRONTEND_DIR = _ROOT_FRONTEND if _ROOT_FRONTEND.exists() else _BUNDLED_FRONTEND


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    if settings.JWT_SECRET_KEY == DEFAULT_DEV_SECRET:
        logger.warning(
            "Using default development JWT_SECRET_KEY. Set a strong secret in .env for production."
        )
    init_db()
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
        allow_origin_regex=r"https://.*\.vercel\.app",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def disable_static_dev_cache(request: Request, call_next):
        response = await call_next(request)
        path = request.url.path.lower()
        if path == "/" or path.endswith((".html", ".js", ".css")):
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
            response.headers["Pragma"] = "no-cache"
        return response

    app.include_router(api_router, prefix=settings.API_V1_PREFIX)

    @app.get("/dashboard.html", include_in_schema=False)
    def redirect_legacy_dashboard() -> RedirectResponse:
        return RedirectResponse(url="/home.html", status_code=302)

    # Serve the complete HTML/CSS/JS frontend directly from FastAPI
    if FRONTEND_DIR.exists():
        app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")

    return app


app = create_app()
