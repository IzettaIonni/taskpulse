from tests.conftest import auth, create_ws, join, register, team


def raci(r, a, c=(), i=()):
    return {"responsibleId": r, "accountableId": a, "consultedIds": list(c), "informedIds": list(i)}


def new_task(client, token, ws_id, **overrides):
    body = {"title": "Write tests", "dueDate": "2026-12-10"}
    body.update(overrides)
    return client.post(f"/api/v1/workspaces/{ws_id}/tasks", headers=auth(token), json=body)


def setup(client):
    ws, people = team(client, size=3)
    (owner_t, owner), (dev_t, dev), (_, qa) = people
    return ws, owner_t, owner, dev_t, dev, qa


def test_create_task_defaults(client):
    ws, owner_t, owner, _, dev, _ = setup(client)
    res = new_task(client, owner_t, ws["id"], raci=raci(dev["id"], owner["id"]))
    assert res.status_code == 201
    t = res.json()
    assert (t["status"], t["priority"], t["description"], t["completedAt"]) == ("todo", "medium", "", None)
    assert t["createdBy"] == owner["id"] and t["workspaceId"] == ws["id"] and t["dueDate"] == "2026-12-10"
    assert t["raci"] == raci(dev["id"], owner["id"])


def test_create_requires_title_due_date_raci(client):
    ws, owner_t, owner, _, dev, _ = setup(client)
    url = f"/api/v1/workspaces/{ws['id']}/tasks"
    good = {"title": "T", "dueDate": "2026-12-10", "raci": raci(dev["id"], owner["id"])}
    for field in ("title", "dueDate", "raci"):
        body = {k: v for k, v in good.items() if k != field}
        res = client.post(url, headers=auth(owner_t), json=body)
        assert res.status_code == 422 and field in res.json()["error"]["details"], field
    res = client.post(url, headers=auth(owner_t), json={**good, "title": "   "})
    assert res.status_code == 422 and "title" in res.json()["error"]["details"]


def test_invalid_calendar_date_422(client):
    ws, owner_t, owner, _, dev, _ = setup(client)
    res = new_task(client, owner_t, ws["id"], dueDate="2026-02-30", raci=raci(dev["id"], owner["id"]))
    assert res.status_code == 422 and "dueDate" in res.json()["error"]["details"]


def test_wrong_types_422_contract_shape(client):
    ws, owner_t, owner, _, dev, _ = setup(client)
    res = new_task(client, owner_t, ws["id"], title=5, raci=raci(dev["id"], owner["id"]))
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "VALIDATION_ERROR" and "detail" not in res.json()
    res = new_task(client, owner_t, ws["id"], status="blocked", raci=raci(dev["id"], owner["id"]))
    assert res.status_code == 422 and "status" in res.json()["error"]["details"]


def test_raci_observer_as_responsible_422(client):
    ws, owner_t, owner, *_ = setup(client)
    inst_t, inst = register(client, role="instructor")
    join(client, inst_t, ws["inviteCode"], project_role=None)
    res = new_task(client, owner_t, ws["id"], raci=raci(inst["id"], owner["id"]))
    assert res.status_code == 422 and "raci" in res.json()["error"]["details"]


def test_raci_duplicate_consulted_422(client):
    ws, owner_t, owner, _, dev, qa = setup(client)
    res = new_task(client, owner_t, ws["id"], raci=raci(dev["id"], owner["id"], c=[qa["id"], qa["id"]]))
    assert res.status_code == 422 and "raci" in res.json()["error"]["details"]


def test_raci_non_member_informed_422(client):
    ws, owner_t, owner, _, dev, _ = setup(client)
    _, stranger = register(client)
    res = new_task(client, owner_t, ws["id"], raci=raci(dev["id"], owner["id"], i=[stranger["id"]]))
    assert res.status_code == 422 and "raci" in res.json()["error"]["details"]


def test_patch_status_done_sets_and_clears_completed_at(client):
    ws, owner_t, owner, _, dev, _ = setup(client)
    t = new_task(client, owner_t, ws["id"], raci=raci(dev["id"], owner["id"])).json()
    url = f"/api/v1/workspaces/{ws['id']}/tasks/{t['id']}"
    done = client.patch(url, headers=auth(owner_t), json={"status": "done"}).json()
    assert done["completedAt"] is not None and done["updatedAt"] >= t["updatedAt"]
    assert done["title"] == t["title"]  # untouched fields stay
    back = client.patch(url, headers=auth(owner_t), json={"status": "review"}).json()
    assert back["completedAt"] is None


def test_patch_replaces_raci_as_a_whole(client):
    ws, owner_t, owner, _, dev, qa = setup(client)
    t = new_task(client, owner_t, ws["id"], raci=raci(dev["id"], owner["id"], c=[qa["id"]])).json()
    res = client.patch(f"/api/v1/workspaces/{ws['id']}/tasks/{t['id']}", headers=auth(owner_t),
                       json={"raci": raci(qa["id"], qa["id"])})
    assert res.status_code == 200 and res.json()["raci"] == raci(qa["id"], qa["id"])


def test_patch_empty_body_422(client):
    ws, owner_t, owner, _, dev, _ = setup(client)
    t = new_task(client, owner_t, ws["id"], raci=raci(dev["id"], owner["id"])).json()
    res = client.patch(f"/api/v1/workspaces/{ws['id']}/tasks/{t['id']}", headers=auth(owner_t), json={})
    assert res.status_code == 422


def test_observer_cannot_create_update_delete_403(client):
    ws, owner_t, owner, _, dev, _ = setup(client)
    t = new_task(client, owner_t, ws["id"], raci=raci(dev["id"], owner["id"])).json()
    inst_t, _ = register(client, role="instructor")
    join(client, inst_t, ws["inviteCode"], project_role=None)
    url = f"/api/v1/workspaces/{ws['id']}/tasks"
    assert client.get(url, headers=auth(inst_t)).status_code == 200
    for res in (new_task(client, inst_t, ws["id"], raci=raci(dev["id"], owner["id"])),
                client.patch(f"{url}/{t['id']}", headers=auth(inst_t), json={"status": "done"}),
                client.delete(f"{url}/{t['id']}", headers=auth(inst_t))):
        assert res.status_code == 403 and res.json()["error"]["code"] == "READ_ONLY_OBSERVER"


def test_delete_then_404(client):
    ws, owner_t, owner, _, dev, _ = setup(client)
    t = new_task(client, owner_t, ws["id"], raci=raci(dev["id"], owner["id"])).json()
    url = f"/api/v1/workspaces/{ws['id']}/tasks/{t['id']}"
    assert client.delete(url, headers=auth(owner_t)).status_code == 204
    assert client.delete(url, headers=auth(owner_t)).status_code == 404
    assert client.patch(url, headers=auth(owner_t), json={"status": "done"}).status_code == 404


def test_task_from_other_workspace_404(client):
    ws, owner_t, owner, _, dev, _ = setup(client)
    t = new_task(client, owner_t, ws["id"], raci=raci(dev["id"], owner["id"])).json()
    other = create_ws(client, owner_t, name="Other")
    res = client.patch(f"/api/v1/workspaces/{other['id']}/tasks/{t['id']}", headers=auth(owner_t), json={"status": "done"})
    assert res.status_code == 404 and res.json()["error"]["code"] == "NOT_FOUND"


def test_list_ordered_by_creation(client):
    ws, owner_t, owner, _, dev, _ = setup(client)
    for title in ("first", "second", "third"):
        new_task(client, owner_t, ws["id"], title=title, raci=raci(dev["id"], owner["id"]))
    titles = [t["title"] for t in client.get(f"/api/v1/workspaces/{ws['id']}/tasks", headers=auth(owner_t)).json()]
    assert titles == ["first", "second", "third"]
