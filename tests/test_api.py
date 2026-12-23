def test_index(client):
    assert client.get("/api/").status_code == 200


def test_generate(client):
    response = client.get("/api/generate/model/multiplying_by_11?amount=3&seed=5")
    assert response.status_code == 200
    problems = response.json()["problems"]
    assert len(problems) == 3
    # The app depends on these fields.
    assert set(problems[0]) == {"name", "question", "choices", "answer", "format", "units", "rtl"}


def test_group_draws_from_its_members(client):
    problems = client.get("/api/generate/model/group_of_two?amount=30&seed=5").json()["problems"]
    assert {p["name"] for p in problems} == {"multiplying_by_11", "least_common_multiple"}


def test_unknown_model_is_404(client):
    assert client.get("/api/generate/model/nope").status_code == 404


def test_version(client, monkeypatch, tmp_path):
    monkeypatch.setenv("NUMBLITZ_COMMIT", "abc")
    (tmp_path / "COMMIT").write_text("abd")
    monkeypatch.setenv("NUMBLITZ_SAVED_COMMIT_FILE", str(tmp_path / "COMMIT"))
    assert client.get("/api/version").json() == {"commit": "abc", "rolled_back_from": None, "saved": "abd"}


def test_admin_is_off_in_production(client):
    assert client.get("/admin/").status_code == 404
    assert client.get("/").status_code == 404
