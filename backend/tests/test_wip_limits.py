"""WIP limits per column (contract v1.2): entering a full column is refused; leaving it or moving inside is not."""
from tests.conftest import auth, team
from tests.test_tasks import new_task as _new_task, raci


def new_task(client, token, ws_id, **kw):
    me = client.get("/api/v1/me", headers=auth(token)).json()
    return _new_task(client, token, ws_id, raci=raci(me["id"], me["id"]), **kw)


def set_limits(client, token, ws_id, limits):
    return client.patch(f"/api/v1/workspaces/{ws_id}", headers=auth(token), json={"wipLimits": limits})


def move(client, token, ws_id, task_id, status):
    return client.patch(f"/api/v1/workspaces/{ws_id}/tasks/{task_id}", headers=auth(token), json={"status": status})


def test_default_is_no_limits(client):
    ws, _ = team(client, 2)
    assert ws["wipLimits"] == {"todo": None, "in_progress": None, "review": None}


def test_set_and_clear_limits(client):
    ws, people = team(client, 2)
    res = set_limits(client, people[1][0], ws["id"], {"in_progress": 2})
    assert res.status_code == 200
    assert res.json()["wipLimits"] == {"todo": None, "in_progress": 2, "review": None}
    res = set_limits(client, people[0][0], ws["id"], {"in_progress": None, "review": 3})
    assert res.json()["wipLimits"] == {"todo": None, "in_progress": None, "review": 3}


def test_limit_validation(client):
    ws, people = team(client, 2)
    for bad in ({"in_progress": 0}, {"in_progress": 51}, {"done": 2}, {"in_progress": "two"}, None):
        res = set_limits(client, people[0][0], ws["id"], bad)
        assert res.status_code == 422, bad
        assert res.json()["error"]["code"] == "VALIDATION_ERROR"


def test_observer_cannot_set_limits(client):
    from tests.conftest import join, register
    ws, _ = team(client, 2)
    inst, _ = register(client, role="instructor")
    join(client, inst, ws["inviteCode"], project_role=None)
    assert set_limits(client, inst, ws["id"], {"todo": 3}).status_code == 403


def test_entering_a_full_column_is_409(client):
    ws, people = team(client, 2)
    token = people[0][0]
    a = new_task(client, token, ws["id"], status="in_progress").json()
    b = new_task(client, token, ws["id"], status="in_progress").json()
    c = new_task(client, token, ws["id"], status="todo").json()
    assert set_limits(client, token, ws["id"], {"in_progress": 2}).status_code == 200

    res = move(client, token, ws["id"], c["id"], "in_progress")
    assert res.status_code == 409 and res.json()["error"]["code"] == "WIP_LIMIT_REACHED"
    assert "In Progress" in res.json()["error"]["message"]
    res = new_task(client, token, ws["id"], status="in_progress")
    assert res.status_code == 409 and res.json()["error"]["code"] == "WIP_LIMIT_REACHED"

    # Inside the column and out of it stay allowed.
    assert client.patch(f"/api/v1/workspaces/{ws['id']}/tasks/{a['id']}", headers=auth(token),
                        json={"status": "in_progress", "title": "Renamed"}).status_code == 200
    assert move(client, token, ws["id"], b["id"], "review").status_code == 200
    assert move(client, token, ws["id"], c["id"], "in_progress").status_code == 200  # a seat freed up


def test_done_is_never_limited_and_lowering_below_count_is_allowed(client):
    ws, people = team(client, 2)
    token = people[0][0]
    for _ in range(3):
        new_task(client, token, ws["id"], status="review")
    res = set_limits(client, token, ws["id"], {"review": 1})
    assert res.status_code == 200  # existing cards stay; only new arrivals are refused
    t = new_task(client, token, ws["id"], status="done")
    assert t.status_code == 201
