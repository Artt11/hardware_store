# ruff: noqa: S311 - random picks a traffic mix, not secrets
"""Load test: realistic storefront traffic against a running API (no extra dependencies).

    python tests/load/loadtest.py --base http://127.0.0.1:8000 --users 50 --seconds 60

Traffic mix per virtual user loop: 55% catalog pages, 20% search, 15% product
pages, 8% cart writes, 2% checkout (cash on delivery, pickup). Each user is a
separate guest with its own cart token. Never point this at production: checkout
creates real orders and decrements stock. Use a copy of the database.

Pass criteria (exit code 1 otherwise): no 5xx, p95 under --p95-ms for every endpoint.
"""

import argparse
import asyncio
import random  # traffic mix only, nothing security-related
import statistics
import sys
import time
from collections import defaultdict

import httpx

H = {"X-Requested-With": "loadtest"}


class Stats:
    def __init__(self) -> None:
        self.latency: dict[str, list[float]] = defaultdict(list)
        self.codes: dict[str, dict[int, int]] = defaultdict(lambda: defaultdict(int))

    def record(self, name: str, started: float, status: int) -> None:
        self.latency[name].append((time.perf_counter() - started) * 1000)
        self.codes[name][status] += 1


async def virtual_user(client: httpx.AsyncClient, deadline: float, catalog: dict, stats: Stats) -> None:
    token: str | None = None
    while time.perf_counter() < deadline:
        roll = random.random()
        started = time.perf_counter()
        headers = {**H, **({"X-Session-Token": token} if token else {})}
        if roll < 0.55:
            name = "GET /products"
            params = {"page": random.randint(1, 20), "page_size": 24}
            if random.random() < 0.5:
                params["category"] = random.choice(catalog["categories"])
            r = await client.get("/api/v1/products", params=params)
        elif roll < 0.75:
            name = "GET /products?q"
            r = await client.get(
                "/api/v1/products", params={"q": random.choice(catalog["terms"]), "page_size": 24}
            )
        elif roll < 0.90:
            name = "GET /products/{slug}"
            r = await client.get(f"/api/v1/products/{random.choice(catalog['slugs'])}")
        elif roll < 0.98:
            name = "PUT /cart/items"
            r = await client.put(
                f"/api/v1/cart/items/{random.choice(catalog['ids'])}", json={"quantity": 1}, headers=headers
            )
            token = r.headers.get("X-Session-Token", token)
        else:
            if not token:
                continue
            name = "POST /checkout"
            r = await client.post(
                "/api/v1/checkout",
                headers=headers,
                json={
                    "delivery_method": "pickup",
                    "payment_method": "cash_on_delivery",
                    "customer": {"name": "Load Test", "phone": "+37400000000", "email": "load@example.com"},
                },
            )
        stats.record(name, started, r.status_code)


async def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://127.0.0.1:8000")
    parser.add_argument("--users", type=int, default=50)
    parser.add_argument("--seconds", type=int, default=60)
    parser.add_argument("--p95-ms", type=float, default=500)
    args = parser.parse_args()

    limits = httpx.Limits(max_connections=args.users, max_keepalive_connections=args.users)
    async with httpx.AsyncClient(base_url=args.base, timeout=30, limits=limits) as client:
        first = (await client.get("/api/v1/products", params={"page_size": 100, "in_stock": "true"})).json()
        categories = [c["slug"] for c in first["facets"]["categories"]]
        catalog = {
            "categories": categories or ["other"],
            "slugs": [p["slug"] for p in first["items"]],
            "ids": [p["id"] for p in first["items"]],
            "terms": ["մուրճ", "պտուտակ", "ներկ", "кран", "drill", "սիլիկոն", "մեխ", "կաբել", "dril", "xyz"],
        }
        stats = Stats()
        deadline = time.perf_counter() + args.seconds
        started = time.perf_counter()
        await asyncio.gather(*(virtual_user(client, deadline, catalog, stats) for _ in range(args.users)))
        elapsed = time.perf_counter() - started

    total = sum(len(v) for v in stats.latency.values())
    print(f"\n{args.users} users, {elapsed:.0f}s, {total} requests, {total / elapsed:.0f} req/s\n")
    print(f"{'endpoint':<24}{'count':>7}{'p50':>8}{'p95':>8}{'p99':>8}{'max':>8}  status codes")
    failed = False
    for name in sorted(stats.latency):
        values = sorted(stats.latency[name])
        q = statistics.quantiles(values, n=100) if len(values) >= 2 else values * 99
        p50, p95, p99 = q[49], q[94], q[98]
        codes = dict(sorted(stats.codes[name].items()))
        five_xx = sum(n for code, n in codes.items() if code >= 500)
        failed |= five_xx > 0 or p95 > args.p95_ms
        print(f"{name:<24}{len(values):>7}{p50:>8.0f}{p95:>8.0f}{p99:>8.0f}{values[-1]:>8.0f}  {codes}")
    print("\nRESULT:", "FAIL" if failed else "PASS", f"(no 5xx, p95 < {args.p95_ms:.0f} ms)")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
