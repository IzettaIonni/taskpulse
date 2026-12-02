from tests.conftest import auth, join, register, team


def review(client, token, ws_id, reviewee_id, t=4, c=4, r=4, comment="", sprint=None):
    body = {"revieweeId": reviewee_id, "technical": t, "communication": c, "reliability": r, "comment": comment}
    if sprint is not None:
        body["sprint"] = sprint
    return client.post(f"/api/v1/workspaces/{ws_id}/peer-reviews", headers=auth(token), json=body)


def observer(client, ws):
    tok, user = register(client, role="instructor")
    join(client, tok, ws["inviteCode"], project_role=None)
    return tok, user


def test_submit_and_list_mine(client):
    ws, ((a_t, a), (b_t, b), _) = team(client, size=3)
    res = review(client, a_t, ws["id"], b["id"], comment="Great work")
    assert res.status_code == 201
    pr = res.json()
    assert pr["sprint"] == "Sprint 1" and pr["revieweeId"] == b["id"] and pr["comment"] == "Great work"
    mine = client.get(f"/api/v1/workspaces/{ws['id']}/peer-reviews/mine", headers=auth(a_t))
    assert mine.status_code == 200 and [x["id"] for x in mine.json()] == [pr["id"]]
    assert "reviewerId" not in res.text and "reviewerId" not in mine.text
    assert client.get(f"/api/v1/workspaces/{ws['id']}/peer-reviews/mine", headers=auth(b_t)).json() == []


def test_self_review_422(client):
    ws, ((a_t, a), *_) = team(client, size=2)
    res = review(client, a_t, ws["id"], a["id"])
    assert res.status_code == 422 and res.json()["error"]["code"] == "SELF_REVIEW"


def test_duplicate_409(client):
    ws, ((a_t, _), (_, b)) = team(client, size=2)
    assert review(client, a_t, ws["id"], b["id"]).status_code == 201
    res = review(client, a_t, ws["id"], b["id"])
    assert res.status_code == 409 and res.json()["error"]["code"] == "ALREADY_REVIEWED"


def test_closed_sprint_422_sprint_closed(client):
    ws, ((a_t, _), (_, b)) = team(client, size=2)
    client.patch(f"/api/v1/workspaces/{ws['id']}", headers=auth(a_t), json={"currentSprint": "Sprint 2"})
    res = review(client, a_t, ws["id"], b["id"], sprint="Sprint 1")
    assert res.status_code == 422 and res.json()["error"]["code"] == "SPRINT_CLOSED"
    assert review(client, a_t, ws["id"], b["id"], sprint="Sprint 2").status_code == 201


def test_rating_out_of_range_or_string_422(client):
    ws, ((a_t, _), (_, b)) = team(client, size=2)
    for bad in (6, 0, "5", 4.5):
        res = review(client, a_t, ws["id"], b["id"], t=bad)
        assert res.status_code == 422 and "technical" in res.json()["error"]["details"], bad


def test_reviewee_must_be_team_member(client):
    ws, ((a_t, _), _) = team(client, size=2)
    inst_t, inst = observer(client, ws)
    _, stranger = register(client)
    for target in (inst["id"], stranger["id"], "u_nope"):
        res = review(client, a_t, ws["id"], target)
        assert res.status_code == 422 and "revieweeId" in res.json()["error"]["details"]


def test_observer_cannot_submit_403(client):
    ws, (_, (_, b)) = team(client, size=2)
    inst_t, _ = observer(client, ws)
    res = review(client, inst_t, ws["id"], b["id"])
    assert res.status_code == 403 and res.json()["error"]["code"] == "READ_ONLY_OBSERVER"


def test_summary_student_vs_observer(client):
    ws, ((a_t, _), (_, b), _) = team(client, size=3)
    review(client, a_t, ws["id"], b["id"], comment="Reliable")
    inst_t, _ = observer(client, ws)
    url = f"/api/v1/workspaces/{ws['id']}/peer-reviews/summary"
    student = client.get(url, headers=auth(a_t))
    assert student.status_code == 200 and student.json()["comments"] == []
    teacher = client.get(url, headers=auth(inst_t))
    assert teacher.json()["comments"] == [{"revieweeId": b["id"], "comment": "Reliable",
                                           "technical": 4, "communication": 4, "reliability": 4}]
    assert "reviewerId" not in teacher.text


def test_summary_averages_and_given_count(client):
    ws, ((a_t, a), (b_t, b), (_, c)) = team(client, size=3)
    review(client, a_t, ws["id"], b["id"], t=4, c=4, r=5)
    summary = client.get(f"/api/v1/workspaces/{ws['id']}/peer-reviews/summary", headers=auth(b_t)).json()
    by_id = {m["userId"]: m for m in summary["members"]}
    assert summary["sprint"] == "Sprint 1"
    assert set(by_id) == {a["id"], b["id"], c["id"]}
    assert by_id[b["id"]]["average"] == 4.33 and by_id[b["id"]]["reliability"] == 5
    assert by_id[b["id"]]["reviewCount"] == 1 and by_id[a["id"]]["givenCount"] == 1
    assert by_id[c["id"]]["average"] is None and by_id[c["id"]]["givenCount"] == 0


def test_summary_for_past_sprint_via_query(client):
    ws, ((a_t, _), (_, b)) = team(client, size=2)
    review(client, a_t, ws["id"], b["id"])
    client.patch(f"/api/v1/workspaces/{ws['id']}", headers=auth(a_t), json={"currentSprint": "Sprint 2"})
    base = f"/api/v1/workspaces/{ws['id']}/peer-reviews"
    assert client.get(f"{base}/summary", headers=auth(a_t)).json()["sprint"] == "Sprint 2"
    past = client.get(f"{base}/summary", headers=auth(a_t), params={"sprint": "Sprint 1"}).json()
    assert past["sprint"] == "Sprint 1" and {m["userId"]: m["reviewCount"] for m in past["members"]}[b["id"]] == 1
    assert len(client.get(f"{base}/mine", headers=auth(a_t), params={"sprint": "Sprint 1"}).json()) == 1
    assert client.get(f"{base}/mine", headers=auth(a_t)).json() == []


def test_unknown_or_long_sprint_query_returns_empty_not_error(client):
    ws, ((a_t, _), _) = team(client, size=2)
    base = f"/api/v1/workspaces/{ws['id']}/peer-reviews"
    long = "x" * 41
    assert client.get(f"{base}/mine", headers=auth(a_t), params={"sprint": long}).json() == []
    res = client.get(f"{base}/summary", headers=auth(a_t), params={"sprint": long})
    assert res.status_code == 200 and all(m["reviewCount"] == 0 for m in res.json()["members"])
