"""Application settings from environment / .env (pydantic-settings).

In production the app refuses to start with weak or missing secrets, a missing
database password, insecure cookies, or localhost CORS origins.
"""

import logging
import re
import secrets
from functools import cached_property
from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL

logger = logging.getLogger(__name__)

WEAK_SECRETS = {
    "changeme",
    "secret",
    "password",
    "replace_with_64_char_hex_secret_generated_by_openssl_rand_hex_32",
    "replace_with_distinct_64_char_hex_refresh_secret_key",
}
MIN_SECRET_LENGTH = 32
MIN_DISTINCT_CHARS = 16


def _is_strong(value: str) -> bool:
    return (
        len(value) >= MIN_SECRET_LENGTH
        and value.lower() not in WEAK_SECRETS
        and len(set(value)) >= MIN_DISTINCT_CHARS
    )


def _is_public_https_origin(origin: str) -> bool:
    return bool(re.fullmatch(r"https://[a-z0-9.-]+(:[0-9]{1,5})?", origin)) and "localhost" not in origin


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    PROJECT_NAME: str = "Suro Hardware Store API"
    API_V1_PREFIX: str = "/api/v1"
    # Required, no default: forgetting it must fail closed, not run dev settings in production.
    ENVIRONMENT: Literal["development", "test", "production"]

    POSTGRES_USER: str = "postgres"
    POSTGRES_PASSWORD: SecretStr = SecretStr("")
    POSTGRES_HOST: str = "localhost"
    POSTGRES_PORT: int = 5432
    POSTGRES_DB: str = "hardware_store"
    DB_POOL_SIZE: int = Field(default=10, ge=1, le=100)
    DB_MAX_OVERFLOW: int = Field(default=5, ge=0, le=100)
    # SSD storage: random reads cost about as much as sequential ones.
    DB_RANDOM_PAGE_COST: float = Field(default=1.1, ge=1.0, le=10.0)

    JWT_SECRET: SecretStr = SecretStr("")
    JWT_REFRESH_SECRET: SecretStr = SecretStr("")
    JWT_ALGORITHM: Literal["HS256"] = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(default=15, ge=1, le=60)
    REFRESH_TOKEN_EXPIRE_DAYS: int = Field(default=7, ge=1, le=30)
    # A just-rotated refresh token is still accepted this long (parallel tabs refreshing at once).
    REFRESH_REUSE_GRACE_SECONDS: int = Field(default=15, ge=0, le=60)

    ACCESS_COOKIE_NAME: str = "suro_access"
    REFRESH_COOKIE_NAME: str = "suro_refresh"
    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: Literal["lax", "strict"] = "lax"

    RATE_LIMIT_LOGIN_MAX: int = 5
    RATE_LIMIT_REGISTER_MAX: int = 5
    RATE_LIMIT_CHECKOUT_MAX: int = 10
    RATE_LIMIT_WINDOW_SECONDS: int = Field(default=60, ge=1, le=3600)
    # Requests from these proxy IPs may set X-Forwarded-For; everyone else is keyed by peer IP.
    TRUSTED_PROXY_IPS: list[str] = []
    LOGIN_LOCKOUT_THRESHOLD: int = 10
    LOGIN_LOCKOUT_MINUTES: int = 15

    # memory: per process (dev/test only). postgres: shared by all workers (required in production).
    RATE_LIMIT_BACKEND: Literal["memory", "postgres"] = "postgres"

    CORS_ORIGINS: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
    ]

    # Card payments need a payment-gateway integration that does not exist yet; until
    # then checkout refuses them instead of creating orders that can never be paid.
    CARD_PAYMENTS_ENABLED: bool = False

    # Storefront origin used to build links in emails (password reset, verification).
    STORE_PUBLIC_URL: str = "http://localhost:5173"
    # console: emails are logged, not sent (dev). smtp: sent through SMTP_* below.
    EMAIL_BACKEND: Literal["console", "smtp"] = "console"
    EMAIL_FROM: str = "Suro <no-reply@localhost>"
    SMTP_HOST: str = ""
    SMTP_PORT: int = Field(default=587, ge=1, le=65535)
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: SecretStr = SecretStr("")
    SMTP_SECURITY: Literal["starttls", "ssl"] = "starttls"
    SMTP_TIMEOUT_SECONDS: int = Field(default=15, ge=1, le=120)
    PASSWORD_RESET_TOKEN_MINUTES: int = Field(default=30, ge=5, le=240)
    EMAIL_VERIFY_TOKEN_HOURS: int = Field(default=48, ge=1, le=168)

    LOG_LEVEL: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    # text for humans in development; json (one object per line) for log shipping.
    LOG_FORMAT: Literal["text", "json"] | None = None
    # Error tracking. Empty = disabled. Personal data is never sent (send_default_pii=False).
    SENTRY_DSN: SecretStr = SecretStr("")
    SENTRY_TRACES_SAMPLE_RATE: float = Field(default=0.0, ge=0.0, le=1.0)

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT == "production"

    @property
    def jwt_audience(self) -> str:
        """Tokens from one environment are rejected by another even if secrets leak across."""
        return f"suro-api:{self.ENVIRONMENT}"

    @property
    def access_cookie_path(self) -> str:
        # __Host- cookies (production) must use Path=/.
        return "/" if self.is_production else "/api"

    @property
    def refresh_cookie_path(self) -> str:
        return "/" if self.is_production else f"{self.API_V1_PREFIX}/auth"

    @cached_property
    def DATABASE_URL(self) -> str:  # noqa: N802 - settings-style name
        """asyncpg URL; URL.create escapes special characters in the password."""
        return URL.create(
            "postgresql+asyncpg",
            username=self.POSTGRES_USER,
            password=self.POSTGRES_PASSWORD.get_secret_value() or None,
            host=self.POSTGRES_HOST,
            port=self.POSTGRES_PORT,
            database=self.POSTGRES_DB,
        ).render_as_string(hide_password=False)

    @property
    def log_format(self) -> Literal["text", "json"]:
        return self.LOG_FORMAT or ("json" if self.is_production else "text")

    def _production_errors(self) -> list[str]:
        access = self.JWT_SECRET.get_secret_value()
        refresh = self.JWT_REFRESH_SECRET.get_secret_value()
        errors: list[str] = []
        if not _is_strong(access):
            errors.append("JWT_SECRET must be a strong random value (>= 32 chars)")
        if not _is_strong(refresh):
            errors.append("JWT_REFRESH_SECRET must be a strong random value (>= 32 chars)")
        if access and access == refresh:
            errors.append("JWT_SECRET and JWT_REFRESH_SECRET must differ")
        if not self.POSTGRES_PASSWORD.get_secret_value():
            errors.append("POSTGRES_PASSWORD is required in production")
        if not self.CORS_ORIGINS:
            errors.append("CORS_ORIGINS must list the storefront origin in production")
        errors += [
            f"CORS_ORIGINS entry {origin!r} must be a bare https:// origin"
            for origin in self.CORS_ORIGINS
            if not _is_public_https_origin(origin)
        ]
        if not _is_public_https_origin(self.STORE_PUBLIC_URL):
            errors.append("STORE_PUBLIC_URL must be the storefront's https:// origin")
        if self.RATE_LIMIT_BACKEND != "postgres":
            errors.append("RATE_LIMIT_BACKEND must be 'postgres' (memory limits are per worker)")
        if self.EMAIL_BACKEND == "smtp" and not self.SMTP_HOST:
            errors.append("SMTP_HOST is required when EMAIL_BACKEND=smtp")
        return errors

    @model_validator(mode="after")
    def _enforce_safe_configuration(self) -> "Settings":
        if self.is_production:
            errors = self._production_errors()
            if errors:
                raise ValueError("; ".join(errors))
            if self.EMAIL_BACKEND == "console":
                logger.warning("EMAIL_BACKEND=console: customer emails are NOT sent")
            self.COOKIE_SECURE = True
            # __Host- prefix: Secure, Path=/, no Domain, so sibling subdomains cannot plant cookies.
            for name in ("ACCESS_COOKIE_NAME", "REFRESH_COOKIE_NAME"):
                value = getattr(self, name)
                if not value.startswith("__Host-"):
                    setattr(self, name, f"__Host-{value}")
            return self

        # Development/test: ephemeral secrets keep the app runnable without a .env.
        # Tokens become invalid on restart and differ per worker (run one worker in dev).
        access = self.JWT_SECRET.get_secret_value()
        refresh = self.JWT_REFRESH_SECRET.get_secret_value()
        if not access:
            self.JWT_SECRET = SecretStr(secrets.token_urlsafe(48))
            logger.warning("JWT_SECRET not set; using an ephemeral development secret")
        if not refresh:
            self.JWT_REFRESH_SECRET = SecretStr(secrets.token_urlsafe(48))
            logger.warning("JWT_REFRESH_SECRET not set; using an ephemeral development secret")
        return self


settings = Settings()
