from fastapi import APIRouter

from app.api.routes import analytics, auth, health, meetings, settings, tasks

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(meetings.router)
api_router.include_router(tasks.router)
api_router.include_router(analytics.router)
api_router.include_router(settings.router)
