"""Writes must be committed before the client sees a success response (final review, Important 2)."""
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session


def test_commit_happens_before_response_body_is_sent(app, monkeypatch):
    events = []
    real_commit = Session.commit

    def commit(self):
        events.append("commit")
        return real_commit(self)

    monkeypatch.setattr(Session, "commit", commit)

    async def recording_app(scope, receive, send):
        async def wrapped_send(message):
            if message["type"] == "http.response.body":
                events.append("body-sent")
            await send(message)
        await app(scope, receive, wrapped_send)

    client = TestClient(recording_app)
    res = client.post("/api/v1/auth/register", json={
        "fullName": "Order Test", "email": "order@uni.kz", "password": "password123", "accountRole": "student"})
    assert res.status_code == 201
    assert "commit" in events and events.index("commit") < events.index("body-sent"), events
