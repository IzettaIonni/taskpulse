"""GET /demo: the public demo accounts, only on a demo server (DEMO_ENABLED=true). Contract v1.3."""
from fastapi import APIRouter

from app import demo, errors, models
from app.config import get_settings
from app.schemas import DemoAccountOut, DemoInfoOut

router = APIRouter(tags=["Demo"])


def is_demo_account(user: models.User) -> bool:
    """A shared demo account on a demo server: it may use the demo teams but not change who it is or leave them."""
    return get_settings().demo_enabled and user.id in demo.USER_IDS


def forbid_for_demo(user: models.User, what: str) -> None:
    if is_demo_account(user):
        raise errors.ApiError(403, "DEMO_ACCOUNT", f"Demo accounts are shared, so they can't {what}. Register your own account for that.")


@router.get("/demo", response_model=DemoInfoOut)
def demo_info():
    if not get_settings().demo_enabled:
        raise errors.ApiError(404, "NOT_FOUND", "This server has no demo accounts.")
    names = {email: name for _, name, email, _ in demo.USERS}
    return DemoInfoOut(password=demo.DEMO_PASSWORD, resets="daily",
                       accounts=[DemoAccountOut(email=e, full_name=names[e], role=r) for e, r in demo.SIGN_IN_ACCOUNTS])
