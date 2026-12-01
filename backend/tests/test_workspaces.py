import re
import threading

from fastapi.testclient import TestClient

from tests.conftest import auth, create_ws, join, register, team


def test_create_workspace_owner_and_invite_code(client):
    token, user = register(client)
    res = client.post("/api/v1/workspaces", headers=auth(token),
                      json={"name": "Group 11", "courseCode": "PjM 101", "projectRole": "PM"})
    assert res.status_code == 201
    ws = res.json()
    assert re.fullmatch(r"TP-[A-HJ-NP-Z2-9]{4}", ws["inviteCode"])
    assert ws["myMembership"] == {"memberRole": "owner", "projectRole": "PM"}
    assert ws["ownerId"] == user["id"] and ws["memberCount"] == 1 and ws["maxMembers"] == 6
    assert ws["currentSprint"] == "Sprint 1" and ws["sprints"] == ["Sprint 1"]


def test_create_workspace_validation(client):
    token, _ = register(client)
    res = client.post("/api/v1/workspaces", headers=auth(token), json={"name": "x", "courseCode": "", "projectRole": "BOSS"})
    assert res.status_code == 422
    assert {"name", "courseCode", "projectRole"} <= set(res.json()["error"]["details"])


def test_instructor_cannot_create_workspace_403(client):
    token, _ = register(client, role="instructor")
    res = client.post("/api/v1/workspaces", headers=auth(token), json={"name": "Team", "courseCode": "X", "projectRole": "PM"})
    assert res.status_code == 403 and res.json()["error"]["code"] == "FORBIDDEN"


def test_join_case_insensitive_and_rejoin_is_200(client):
    owner, _ = register(client)
    ws = create_ws(client, owner)
    student, _ = register(client)
    res = join(client, student, ws["inviteCode"].lower())
    assert res.status_code == 200 and res.json()["myMembership"]["memberRole"] == "member"
    assert join(client, student, ws["inviteCode"]).status_code == 200
    assert client.get(f"/api/v1/workspaces/{ws['id']}", headers=auth(owner)).json()["memberCount"] == 2


def test_join_requires_project_role_for_students(client):
    owner, _ = register(client)
    ws = create_ws(client, owner)
    student, _ = register(client)
    res = join(client, student, ws["inviteCode"], project_role=None)
    assert res.status_code == 422 and "projectRole" in res.json()["error"]["details"]


def test_join_unknown_code_404_invite_not_found(client):
    token, _ = register(client)
    res = join(client, token, "TP-ZZZZ")
    assert res.status_code == 404 and res.json()["error"]["code"] == "INVITE_NOT_FOUND"


def test_seventh_student_gets_409_workspace_full_instructor_still_joins_as_observer(client):
    ws, _ = team(client, size=6)
    seventh, _ = register(client)
    res = join(client, seventh, ws["inviteCode"])
    assert res.status_code == 409 and res.json()["error"]["code"] == "WORKSPACE_FULL"
    inst, _ = register(client, role="instructor")
    res = join(client, inst, ws["inviteCode"], project_role=None)
    assert res.status_code == 200
    assert res.json()["myMembership"] == {"memberRole": "observer", "projectRole": None}
    assert res.json()["memberCount"] == 6


def test_concurrent_joins_do_not_exceed_six_seats(app, client, monkeypatch):
    ws, _ = team(client, size=5)
    tokens = [register(client)[0], register(client)[0]]
    # Widen the race window between "count seats" and "insert membership" so that a missing
    # row lock reliably lets both joins through.
    import time
    from app.routers import workspaces as ws_router
    real_count = ws_router.seats_taken
    monkeypatch.setattr(ws_router, "seats_taken", lambda db, wid: (real_count(db, wid), time.sleep(0.3))[0])
    results, barrier = [], threading.Barrier(2)

    def worker(tok):
        c = TestClient(app, raise_server_exceptions=False)
        barrier.wait()
        results.append((join(c, tok, ws["inviteCode"]).status_code, tok))

    threads = [threading.Thread(target=worker, args=(t,)) for t in tokens]
    for t in threads: t.start()
    for t in threads: t.join()
    assert sorted(code for code, _ in results) == [200, 409]
    winner = next(tok for code, tok in results if code == 200)
    seats = [m for m in client.get(f"/api/v1/workspaces/{ws['id']}/members", headers=auth(winner)).json()
             if m["memberRole"] != "observer"]
    assert len(seats) == 6


def test_non_member_gets_404_for_get_members_patch(client):
    owner, _ = register(client)
    ws = create_ws(client, owner)
    stranger, _ = register(client)
    for method, path, body in (("GET", "", None), ("GET", "/members", None), ("PATCH", "", {"name": "Hacked"}),
                               ("PATCH", "/members/me", {"projectRole": "DEV"})):
        res = client.request(method, f"/api/v1/workspaces/{ws['id']}{path}", headers=auth(stranger), json=body)
        assert res.status_code == 404, (method, path)
        assert res.json()["error"]["code"] == "NOT_FOUND"


def test_observer_cannot_patch_workspace_403_read_only_observer(client):
    owner, _ = register(client)
    ws = create_ws(client, owner)
    inst, _ = register(client, role="instructor")
    join(client, inst, ws["inviteCode"], project_role=None)
    res = client.patch(f"/api/v1/workspaces/{ws['id']}", headers=auth(inst), json={"name": "Nope"})
    assert res.status_code == 403 and res.json()["error"]["code"] == "READ_ONLY_OBSERVER"
    res = client.patch(f"/api/v1/workspaces/{ws['id']}/members/me", headers=auth(inst), json={"projectRole": "PM"})
    assert res.status_code == 403


def test_patch_workspace_and_my_role(client):
    owner, user = register(client)
    ws = create_ws(client, owner)
    res = client.patch(f"/api/v1/workspaces/{ws['id']}", headers=auth(owner), json={"name": "Renamed"})
    assert res.status_code == 200 and res.json()["name"] == "Renamed"
    assert client.patch(f"/api/v1/workspaces/{ws['id']}", headers=auth(owner), json={}).status_code == 422
    res = client.patch(f"/api/v1/workspaces/{ws['id']}/members/me", headers=auth(owner), json={"projectRole": "QA"})
    assert res.status_code == 200 and res.json()["projectRole"] == "QA" and res.json()["userId"] == user["id"]


def test_sprint_change_appends_history(client):
    owner, _ = register(client)
    ws = create_ws(client, owner)
    url = f"/api/v1/workspaces/{ws['id']}"
    client.patch(url, headers=auth(owner), json={"currentSprint": "Sprint 2"})
    res = client.patch(url, headers=auth(owner), json={"currentSprint": "Sprint 1"})
    assert res.json()["currentSprint"] == "Sprint 1"
    assert res.json()["sprints"] == ["Sprint 2", "Sprint 1"]


def test_list_workspaces_only_mine(client):
    a, _ = register(client)
    b, _ = register(client)
    create_ws(client, a, name="A team")
    create_ws(client, b, name="B team")
    names = [w["name"] for w in client.get("/api/v1/workspaces", headers=auth(a)).json()]
    assert names == ["A team"]


def test_members_include_observers_with_fields(client):
    ws, people = team(client, size=2)
    inst, _ = register(client, role="instructor")
    join(client, inst, ws["inviteCode"], project_role=None)
    members = client.get(f"/api/v1/workspaces/{ws['id']}/members", headers=auth(people[0][0])).json()
    assert [m["memberRole"] for m in members] == ["owner", "member", "observer"]
    assert set(members[0]) == {"userId", "fullName", "email", "memberRole", "projectRole", "joinedAt"}
