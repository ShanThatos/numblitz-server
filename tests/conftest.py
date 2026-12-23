import os

import pytest
from fake_supabase import start_fake_supabase

# config.clients reads these when it is imported, so set them before the tests load.
_server = start_fake_supabase()
os.environ["SUPABASE_URL"] = f"http://127.0.0.1:{_server.server_port}"
os.environ["SUPABASE_SERVICE_KEY"] = "test.test.test"
os.environ.pop("ENVIRONMENT", None)


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from main import app

    return TestClient(app)
