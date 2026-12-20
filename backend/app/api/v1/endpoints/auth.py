"""Auth endpoints. Tokens are only ever sent as HttpOnly cookies (audit R2), never
in response bodies.

Development: access cookie Path=/api, refresh cookie Path=/api/v1/auth.
Production:  `__Host-` prefixed, Secure, Path=/ (blocks cookies planted from sibling
subdomains). SameSite is lax|strict, so the storefront must be served same-site as
the API (in dev the Vite server proxies /api to the backend).

A guest cart identified by X-Session-Token is merged into the account on login and
registration.
"""

from typing import Annotated, Any

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse

from app.api.deps import CurrentUser, DbSession, single_cookie
from app.core.config import settings
from app.core.middleware import rate_limit
from app.core.security import TokenKind, default_lifetime
from app.models.session import UserSession
from app.models.user import User
from app.schemas.auth import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    RegisterRequest,
    ResetPasswordRequest,
    UserProfile,
    VerifyEmailRequest,
)
from app.services import auth as service
from app.services import cart as cart_service
from app.services import notifications
from app.services.auth import InvalidSession
from app.services.email import send_safely
from app.services.tokens import InvalidToken

router = APIRouter(prefix="/auth", tags=["Authentication"])
GuestToken = Annotated[str | None, Header(alias="X-Session-Token", max_length=64)]

_window = settings.RATE_LIMIT_WINDOW_SECONDS
login_limit = rate_limit("login", max_requests=settings.RATE_LIMIT_LOGIN_MAX, window_seconds=_window)
register_limit = rate_limit("register", max_requests=settings.RATE_LIMIT_REGISTER_MAX, window_seconds=_window)
refresh_limit = rate_limit("refresh", max_requests=30, window_seconds=_window)
password_limit = rate_limit("password", max_requests=settings.RATE_LIMIT_LOGIN_MAX, window_seconds=_window)
email_limit = rate_limit("verify-email", max_requests=settings.RATE_LIMIT_LOGIN_MAX, window_seconds=_window)
INVALID_LINK = HTTPException(status.HTTP_400_BAD_REQUEST, "This link is invalid or has expired.")


def _cookie_options() -> dict[str, Any]:
    return {"httponly": True, "secure": settings.COOKIE_SECURE, "samesite": settings.COOKIE_SAMESITE}


def _set_session_cookies(response: Response, user: User, session: UserSession) -> None:
    access, refresh = service.issue_tokens(user, session)
    response.set_cookie(
        settings.ACCESS_COOKIE_NAME,
        access,
        path=settings.access_cookie_path,
        # The cookie outlives the 15-minute JWT on purpose: an expired token must still
        # reach the API so optional-auth routes answer 401 (client refreshes) instead of
        # silently treating a signed-in customer as a guest (wrong prices, empty cart).
        max_age=int(default_lifetime("refresh").total_seconds()),
        **_cookie_options(),
    )
    response.set_cookie(
        settings.REFRESH_COOKIE_NAME,
        refresh,
        path=settings.refresh_cookie_path,
        max_age=int(default_lifetime("refresh").total_seconds()),
        **_cookie_options(),
    )


def _clear_session_cookies(response: Response) -> None:
    response.delete_cookie(settings.ACCESS_COOKIE_NAME, path=settings.access_cookie_path, **_cookie_options())
    response.delete_cookie(
        settings.REFRESH_COOKIE_NAME, path=settings.refresh_cookie_path, **_cookie_options()
    )


async def _merge_guest_cart(db: DbSession, user: User, guest_token: str | None) -> None:
    await cart_service.merge_guest_cart(db, user=user, guest_token=guest_token)
    await db.commit()


@router.post(
    "/register",
    response_model=UserProfile,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(register_limit)],
)
async def register(
    payload: RegisterRequest,
    response: Response,
    db: DbSession,
    background: BackgroundTasks,
    guest_token: GuestToken = None,
) -> UserProfile:
    try:
        user = await service.register(db, payload)
    except service.EmailTaken:
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists.") from None
    await _merge_guest_cart(db, user, guest_token)
    _set_session_cookies(response, user, await service.start_session(db, user))
    token = await service.issue_email_verification(db, user)
    if token:
        background.add_task(send_safely, notifications.verify_email(user.email, token))
    return UserProfile.model_validate(user)


@router.post("/login", response_model=UserProfile, dependencies=[Depends(login_limit)])
async def login(
    payload: LoginRequest, response: Response, db: DbSession, guest_token: GuestToken = None
) -> UserProfile:
    try:
        user = await service.authenticate(db, str(payload.email), payload.password)
    except service.InvalidCredentials:
        # One answer for wrong password, unknown email, locked or disabled account.
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password.") from None
    await _merge_guest_cart(db, user, guest_token)
    _set_session_cookies(response, user, await service.start_session(db, user))
    return UserProfile.model_validate(user)


@router.post("/refresh", response_model=UserProfile, dependencies=[Depends(refresh_limit)])
async def refresh(request: Request, db: DbSession) -> Response:
    """Rotates both tokens. An invalid, revoked or replayed refresh token clears the cookies."""
    try:
        user, session = await service.rotate_refresh(db, single_cookie(request, settings.REFRESH_COOKIE_NAME))
    except InvalidSession:
        expired = JSONResponse(
            {"detail": "Session expired. Please sign in again."}, status_code=status.HTTP_401_UNAUTHORIZED
        )
        _clear_session_cookies(expired)
        return expired
    response = JSONResponse(UserProfile.model_validate(user).model_dump(mode="json"))
    _set_session_cookies(response, user, session)
    return response


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(request: Request, db: DbSession) -> Response:
    """Ends this device's session (its access and refresh tokens stop working at once);
    other devices stay signed in. Always clears cookies."""
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    sources: tuple[tuple[str, TokenKind], ...] = (
        (settings.ACCESS_COOKIE_NAME, "access"),
        (settings.REFRESH_COOKIE_NAME, "refresh"),
    )
    for cookie, kind in sources:
        if await service.end_session(db, single_cookie(request, cookie), kind=kind):
            break
    _clear_session_cookies(response)
    return response


@router.get("/me", response_model=UserProfile)
async def me(user: CurrentUser) -> UserProfile:
    return UserProfile.model_validate(user)


@router.post("/password/forgot", status_code=status.HTTP_202_ACCEPTED, dependencies=[Depends(password_limit)])
async def forgot_password(
    payload: ForgotPasswordRequest, db: DbSession, background: BackgroundTasks
) -> Response:
    """Always 202 with an empty body: the answer never tells whether the email exists."""
    email = str(payload.email)
    token = await service.request_password_reset(db, email)
    if token:
        background.add_task(send_safely, notifications.password_reset(email, token))
    return Response(status_code=status.HTTP_202_ACCEPTED)


@router.post(
    "/password/reset", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(password_limit)]
)
async def reset_password(
    payload: ResetPasswordRequest, db: DbSession, background: BackgroundTasks
) -> Response:
    """Sets the new password and signs out every device; the customer then signs in."""
    try:
        user = await service.reset_password(db, payload.token, payload.password)
    except InvalidToken:
        raise INVALID_LINK from None
    background.add_task(send_safely, notifications.password_changed(user.email))
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    _clear_session_cookies(response)
    return response


@router.post("/password/change", response_model=UserProfile, dependencies=[Depends(password_limit)])
async def change_password(
    payload: ChangePasswordRequest, user: CurrentUser, db: DbSession, background: BackgroundTasks
) -> Response:
    """Other devices are signed out; this one gets a fresh session."""
    try:
        updated = await service.change_password(db, user, payload.current_password, payload.new_password)
    except service.InvalidCredentials:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Current password is incorrect.") from None
    response = JSONResponse(UserProfile.model_validate(updated).model_dump(mode="json"))
    _set_session_cookies(response, updated, await service.start_session(db, updated))
    background.add_task(send_safely, notifications.password_changed(updated.email))
    return response


@router.post("/email/verify", response_model=UserProfile, dependencies=[Depends(email_limit)])
async def verify_email(payload: VerifyEmailRequest, db: DbSession) -> UserProfile:
    try:
        user = await service.verify_email(db, payload.token)
    except InvalidToken:
        raise INVALID_LINK from None
    return UserProfile.model_validate(user)


@router.post(
    "/email/verify/resend", status_code=status.HTTP_202_ACCEPTED, dependencies=[Depends(email_limit)]
)
async def resend_verification(user: CurrentUser, db: DbSession, background: BackgroundTasks) -> Response:
    token = await service.issue_email_verification(db, user)
    if token:
        background.add_task(send_safely, notifications.verify_email(user.email, token))
    return Response(status_code=status.HTTP_202_ACCEPTED)
