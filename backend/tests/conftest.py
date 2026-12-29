import pytest
from app import create_app
from app.config import TestingConfig
from app.extensions import db as _db


@pytest.fixture()
def app():
    app = create_app(TestingConfig)
    with app.app_context():
        _db.create_all()
        yield app
        _db.session.remove()
        _db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


def get_csrf_headers(client, refresh: bool = False) -> dict:
    cookie_name = "csrf_refresh_token" if refresh else "csrf_access_token"
    cookie = client.get_cookie(cookie_name)
    if cookie:
        return {"X-CSRF-TOKEN": cookie.value}
    return {}
