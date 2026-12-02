"""Request ids, access log and JSON log format."""

import json
import logging

import httpx
import pytest
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import PlainTextResponse
from starlette.routing import Route

from app.core.observability import (
    REQUEST_ID_HEADER,
    JsonFormatter,
    RequestContextMiddleware,
    RequestIdFilter,
    request_id_var,
)


async def echo(request: Request) -> PlainTextResponse:
    return PlainTextResponse(request_id_var.get())


@pytest.fixture
async def client() -> httpx.AsyncClient:
    app = Starlette(routes=[Route("/echo", echo)])
    app.add_middleware(RequestContextMiddleware)
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


async def test_generates_a_request_id_and_exposes_it_to_handlers(client: httpx.AsyncClient) -> None:
    response = await client.get("/echo")

    request_id = response.headers[REQUEST_ID_HEADER]
    assert len(request_id) == 32
    assert response.text == request_id


async def test_keeps_a_well_formed_incoming_id_and_replaces_a_malicious_one(
    client: httpx.AsyncClient,
) -> None:
    kept = await client.get("/echo", headers={REQUEST_ID_HEADER: "proxy-abc-12345"})
    replaced = await client.get("/echo", headers={REQUEST_ID_HEADER: "x\nforged log line"})

    assert kept.headers[REQUEST_ID_HEADER] == "proxy-abc-12345"
    assert replaced.headers[REQUEST_ID_HEADER] != "x\nforged log line"


async def test_access_line_has_no_query_string(
    client: httpx.AsyncClient, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.INFO, logger="app.access"):
        await client.get("/echo", params={"q": "secret search"})

    [record] = [r for r in caplog.records if r.name == "app.access"]
    assert record.status == 200  # type: ignore[attr-defined]
    assert "secret" not in record.getMessage()


def test_json_formatter_includes_request_id_and_extras() -> None:
    record = logging.makeLogRecord({"name": "t", "levelname": "INFO", "msg": "hello %s", "args": ("Երևան",)})
    record.order_number = "SURO-0000001"
    token = request_id_var.set("req-123456")
    try:
        RequestIdFilter().filter(record)
    finally:
        request_id_var.reset(token)

    payload = json.loads(JsonFormatter().format(record))

    assert payload["msg"] == "hello Երևան"
    assert payload["request_id"] == "req-123456"
    assert payload["order_number"] == "SURO-0000001"
