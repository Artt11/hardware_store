# ruff: noqa: S311 - random picks a traffic mix, not secrets
"""Locust load test for the storefront API.

    locust -f tests/load/locustfile.py --host http://127.0.0.1:8000 \
        --headless -u 50 -r 10 -t 60s --csv /tmp/lavna-load

Each virtual user is a separate guest (its own cart token), browsing like a
shopper: catalog pages, filters, search, autocomplete, product pages, cart edits.

Checkout is deliberately NOT part of this file: it creates real orders and
decrements stock. Run it only against a throw-away database copy (see
tests/load/loadtest.py, which includes it).
"""

import os
import random

from locust import HttpUser, between, events, task

H = {"X-Requested-With": "locust"}
TERMS = ["մուրճ", "պտուտակ", "ներկ", "кран", "drill", "սիլիկոն", "մեխ", "կաբել", "dril", "xyz"]
CATALOG: dict[str, list] = {"categories": [], "slugs": [], "ids": []}


@events.test_start.add_listener
def load_catalog(environment, **_kwargs) -> None:
    """Fetch real slugs/ids/categories once so every request hits existing rows."""
    import requests

    r = requests.get(
        f"{environment.host}/api/v1/products", params={"page_size": 100, "in_stock": "true"}, timeout=30
    )
    r.raise_for_status()
    data = r.json()
    CATALOG["categories"] = [c["slug"] for c in data["facets"]["categories"]] or ["other"]
    CATALOG["slugs"] = [p["slug"] for p in data["items"]]
    CATALOG["ids"] = [p["id"] for p in data["items"]]


class Shopper(HttpUser):
    # STRESS=1 removes the think time: users fire requests back-to-back to find the capacity limit.
    wait_time = (lambda _self: 0) if os.environ.get("STRESS") else between(0.5, 2)
    token: str | None = None

    def _headers(self) -> dict[str, str]:
        return {**H, **({"X-Session-Token": self.token} if self.token else {})}

    @task(30)
    def browse_catalog(self) -> None:
        params = {"page": random.randint(1, 20), "page_size": 24}
        if random.random() < 0.5:
            params["category"] = random.choice(CATALOG["categories"])
        self.client.get("/api/v1/products", params=params, name="GET /products")

    @task(5)
    def sort_and_filter(self) -> None:
        params = {
            "page_size": 24,
            "sort": random.choice(["price_asc", "price_desc", "featured"]),
            "min_price": random.choice([0, 500, 1000]),
        }
        self.client.get("/api/v1/products", params=params, name="GET /products?sort&price")

    @task(12)
    def search(self) -> None:
        self.client.get(
            "/api/v1/products", params={"q": random.choice(TERMS), "page_size": 24}, name="GET /products?q"
        )

    @task(8)
    def autocomplete(self) -> None:
        term = random.choice(TERMS)
        self.client.get(
            "/api/v1/search/autocomplete",
            params={"q": term[: random.randint(1, len(term))]},
            name="GET /search/autocomplete",
        )

    @task(15)
    def product_page(self) -> None:
        self.client.get(f"/api/v1/products/{random.choice(CATALOG['slugs'])}", name="GET /products/{slug}")

    @task(3)
    def categories(self) -> None:
        self.client.get("/api/v1/categories", name="GET /categories")

    @task(8)
    def cart_edit(self) -> None:
        with self.client.put(
            f"/api/v1/cart/items/{random.choice(CATALOG['ids'])}",
            json={"quantity": random.randint(1, 3)},
            headers=self._headers(),
            name="PUT /cart/items/{id}",
            catch_response=True,
        ) as r:
            if r.ok:
                self.token = r.headers.get("X-Session-Token", self.token)
                r.success()
            elif r.status_code == 429:
                r.failure("rate limited (429)")

    @task(4)
    def view_cart(self) -> None:
        if self.token:
            self.client.get("/api/v1/cart", headers=self._headers(), name="GET /cart")
