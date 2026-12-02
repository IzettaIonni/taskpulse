"""/workspaces/{id}/peer-reviews* — anonymous, once per teammate per sprint, current sprint only (contract §3 rule 8)."""
import math

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as DbSession

from app import errors, models
from app.access import get_access, seat_member_ids
from app.db import get_db
from app.ids import new_id
from app.schemas import PeerReviewIn, PeerReviewOut, PeerReviewSummaryOut, SummaryComment, SummaryMember
from app.security import current_user

router = APIRouter(tags=["PeerReviews"])


def _round2(x: float) -> float:
    """Half-up rounding to 2 decimals, same as the frontend mock (Math.round(x * 100) / 100)."""
    return math.floor(x * 100 + 0.5) / 100


def _avg(values: list[float]) -> float | None:
    return _round2(sum(values) / len(values)) if values else None


def _sprint_param(sprint: str | None, ws: models.Workspace) -> str:
    return (sprint or "").strip() or ws.current_sprint


def _out(r: models.PeerReview) -> PeerReviewOut:
    return PeerReviewOut(id=r.id, workspace_id=r.workspace_id, sprint=r.sprint, reviewee_id=r.reviewee_id,
                         technical=r.technical, communication=r.communication, reliability=r.reliability,
                         comment=r.comment, created_at=r.created_at)


@router.post("/workspaces/{workspace_id}/peer-reviews", status_code=201, response_model=PeerReviewOut)
def submit_review(workspace_id: str, body: PeerReviewIn, me: models.User = Depends(current_user),
                  db: DbSession = Depends(get_db)):
    ws, _ = get_access(db, me, workspace_id, write=True)
    sprint = body.sprint or ws.current_sprint
    if sprint != ws.current_sprint:
        raise errors.ApiError(422, "SPRINT_CLOSED", f"{sprint} is closed. Reviews can only be submitted for the "
                                                    f"current sprint ({ws.current_sprint}).")
    if body.reviewee_id not in seat_member_ids(db, workspace_id):
        raise errors.validation({"revieweeId": "Reviewee must be a team member of this workspace."})
    if body.reviewee_id == me.id:
        raise errors.ApiError(422, "SELF_REVIEW", "Self-evaluation is not allowed.")
    already = errors.conflict("ALREADY_REVIEWED", f"You already reviewed this teammate for {sprint}.")
    if db.execute(select(models.PeerReview.id).where(
            models.PeerReview.workspace_id == workspace_id, models.PeerReview.sprint == sprint,
            models.PeerReview.reviewer_id == me.id, models.PeerReview.reviewee_id == body.reviewee_id)).first():
        raise already
    review = models.PeerReview(id=new_id("pr"), workspace_id=workspace_id, sprint=sprint, reviewer_id=me.id,
                               reviewee_id=body.reviewee_id, technical=body.technical,
                               communication=body.communication, reliability=body.reliability, comment=body.comment)
    try:
        with db.begin_nested():  # a concurrent duplicate hits the unique constraint
            db.add(review)
            db.flush()
    except IntegrityError:
        raise already from None
    db.refresh(review)
    return _out(review)


@router.get("/workspaces/{workspace_id}/peer-reviews/mine", response_model=list[PeerReviewOut])
def list_mine(workspace_id: str, sprint: str | None = Query(default=None, max_length=40),
              me: models.User = Depends(current_user), db: DbSession = Depends(get_db)):
    ws, _ = get_access(db, me, workspace_id)
    rows = db.execute(select(models.PeerReview).where(
        models.PeerReview.workspace_id == workspace_id, models.PeerReview.sprint == _sprint_param(sprint, ws),
        models.PeerReview.reviewer_id == me.id).order_by(models.PeerReview.created_at)).scalars()
    return [_out(r) for r in rows]


@router.get("/workspaces/{workspace_id}/peer-reviews/summary", response_model=PeerReviewSummaryOut)
def summary(workspace_id: str, sprint: str | None = Query(default=None, max_length=40),
            me: models.User = Depends(current_user), db: DbSession = Depends(get_db)):
    ws, membership = get_access(db, me, workspace_id)
    label = _sprint_param(sprint, ws)
    reviews = list(db.execute(select(models.PeerReview).where(
        models.PeerReview.workspace_id == workspace_id, models.PeerReview.sprint == label)
        .order_by(models.PeerReview.created_at)).scalars())
    seats = db.execute(select(models.Membership.user_id).where(
        models.Membership.workspace_id == workspace_id, models.Membership.member_role != "observer")
        .order_by(models.Membership.joined_at)).scalars()
    members = []
    for uid in seats:
        got = [r for r in reviews if r.reviewee_id == uid]
        members.append(SummaryMember(
            user_id=uid, review_count=len(got), given_count=sum(1 for r in reviews if r.reviewer_id == uid),
            average=_avg([(r.technical + r.communication + r.reliability) / 3 for r in got]),
            technical=_avg([r.technical for r in got]), communication=_avg([r.communication for r in got]),
            reliability=_avg([r.reliability for r in got])))
    comments = [SummaryComment(reviewee_id=r.reviewee_id, comment=r.comment, technical=r.technical,
                               communication=r.communication, reliability=r.reliability)
                for r in reviews] if membership.member_role == "observer" else []
    return PeerReviewSummaryOut(sprint=label, members=members, comments=comments)
