"""ApiError and handlers that render every failure as the contract's Error schema."""
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("taskpulse")


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, details: dict[str, str] | None = None,
                 headers: dict[str, str] | None = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details
        self.headers = headers


def validation(details: dict[str, str], message: str | None = None) -> ApiError:
    return ApiError(422, "VALIDATION_ERROR", message or next(iter(details.values()), "Invalid input"), details)


def unauthorized() -> ApiError:
    return ApiError(401, "UNAUTHORIZED", "Your session has expired. Please sign in again.")


def invalid_credentials() -> ApiError:
    return ApiError(401, "INVALID_CREDENTIALS", "Incorrect email or password.")


def too_many_attempts(retry_after: int) -> ApiError:
    minutes = max(1, round(retry_after / 60))
    return ApiError(429, "TOO_MANY_ATTEMPTS",
                    f"Too many failed sign-in attempts. Try again in {minutes} minute{'s' if minutes != 1 else ''}.",
                    headers={"Retry-After": str(retry_after)})


def forbidden(message: str | None = None) -> ApiError:
    return ApiError(403, "FORBIDDEN", message or "You are not allowed to do this.")


def read_only() -> ApiError:
    return ApiError(403, "READ_ONLY_OBSERVER", "Instructors have read-only access to team workspaces.")


def not_found(what: str = "Resource") -> ApiError:
    return ApiError(404, "NOT_FOUND", f"{what} not found.")


def conflict(code: str, message: str) -> ApiError:
    return ApiError(409, code, message)


def error_body(code: str, message: str, details: dict[str, str] | None = None) -> dict:
    err: dict = {"code": code, "message": message}
    if details:
        err["details"] = details
    return {"error": err}


def _validation_details(exc: RequestValidationError) -> dict[str, str]:
    details: dict[str, str] = {}
    for e in exc.errors():
        loc = [str(p) for p in e.get("loc", ())]
        # loc = ("body", "<field>", ...) for body fields; ("body",) for unparsable JSON.
        key = loc[1] if len(loc) > 1 and loc[0] in ("body", "query", "path") else "_"
        msg = e.get("msg", "Invalid value")
        if e.get("type") == "json_invalid":  # loc holds a character position, not a field
            key, msg = "_", "Request body is not valid JSON."
        msg = msg.removeprefix("Value error, ")  # our validators raise ValueError with ready-made messages
        details.setdefault(key, msg[:1].upper() + msg[1:])
    return details or {"_": "Invalid input."}


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(_: Request, exc: ApiError):
        return JSONResponse(error_body(exc.code, exc.message, exc.details), status_code=exc.status, headers=exc.headers)

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, exc: RequestValidationError):
        details = _validation_details(exc)
        return JSONResponse(error_body("VALIDATION_ERROR", next(iter(details.values())), details), status_code=422)

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_: Request, exc: StarletteHTTPException):
        if exc.status_code == 404:
            return JSONResponse(error_body("NOT_FOUND", "Resource not found."), status_code=404)
        if exc.status_code == 400:  # unparsable body (e.g. not UTF-8): the contract reports invalid input as 422
            return JSONResponse(error_body("VALIDATION_ERROR", "Request body is not valid JSON.",
                                           {"_": "Request body is not valid JSON."}), status_code=422)
        if exc.status_code == 405:
            return JSONResponse(error_body("METHOD_NOT_ALLOWED", "This method is not supported here."), status_code=405,
                                headers=getattr(exc, "headers", None))
        return JSONResponse(error_body("INTERNAL_ERROR" if exc.status_code >= 500 else "VALIDATION_ERROR", str(exc.detail)), status_code=exc.status_code)

    @app.exception_handler(Exception)
    async def _unhandled(_: Request, exc: Exception):
        log.exception("Unhandled error", exc_info=exc)
        return JSONResponse(error_body("INTERNAL_ERROR", "Something went wrong."), status_code=500)
