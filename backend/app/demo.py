"""The demo dataset: two teams with realistic names, a closed sprint with peer reviews and a current one.

Same accounts, ids and data as js/api/mock.js (createSeed). Used by app.seed for local development and e2e tests, and on a
public demo server (DEMO_ENABLED=true), where visitors sign in with the published demo password and the data is
refreshed nightly (python -m app.seed --demo-refresh) without touching anyone else's data.
"""
DEMO_PASSWORD = "demo1234"

# id, full name, email, account role
USERS = [
    ("u_demo_pm", "Aruzhan Bekova", "pm@demo.test", "student"),
    ("u_demo_dev", "Daniyar Seitkali", "dev@demo.test", "student"),
    ("u_demo_ux", "Madina Akhmetova", "ux@demo.test", "student"),
    ("u_demo_qa", "Timur Zhakupov", "qa@demo.test", "student"),
    ("u_demo_inst", "Elena Kim", "instructor@demo.test", "instructor"),
    # Second team: seen by the instructor in "All Teams"; no sign-in button for them.
    ("u_demo2_pm", "Alikhan Nurlanov", "pm2@demo.test", "student"),
    ("u_demo2_dev", "Saule Omarova", "dev2@demo.test", "student"),
    ("u_demo2_ux", "Yerlan Abenov", "ux2@demo.test", "student"),
]
USER_IDS = frozenset(u[0] for u in USERS)

# Shown on the sign-in screen (one-click demo login): email, project/account role label.
SIGN_IN_ACCOUNTS = [
    ("pm@demo.test", "Student · PM"),
    ("dev@demo.test", "Student · DEV"),
    ("qa@demo.test", "Student · QA"),
    ("instructor@demo.test", "Instructor · read-only"),
]

WORKSPACES = [
    # id, name, course, invite code, sprints (last = current), owner
    ("ws_demo", "TaskPulse · Group 11", "PjM 101", "TP-DEMO", ["Sprint 1", "Sprint 2"], "u_demo_pm"),
    ("ws_demo2", "Campus Eats · Group 7", "PjM 101", "TP-EATS", ["Sprint 1", "Sprint 2"], "u_demo2_pm"),
]
WORKSPACE_IDS = frozenset(w[0] for w in WORKSPACES)

# workspace, user, member role, project role
MEMBERSHIPS = [
    ("ws_demo", "u_demo_pm", "owner", "PM"), ("ws_demo", "u_demo_dev", "member", "DEV"),
    ("ws_demo", "u_demo_ux", "member", "UX"), ("ws_demo", "u_demo_qa", "member", "QA"),
    ("ws_demo", "u_demo_inst", "observer", None),
    ("ws_demo2", "u_demo2_pm", "owner", "PM"), ("ws_demo2", "u_demo2_dev", "member", "DEV"),
    ("ws_demo2", "u_demo2_ux", "member", "UX"), ("ws_demo2", "u_demo_inst", "observer", None),
]

# id, workspace, title, description, status, priority, due offset (days from today), R, A, C, I
TASKS = [
    ("t_demo_1", "ws_demo", "Approve Project Charter and MVP scope",
     "Charter v1.2 signed off by the sponsor: goals, Must/Should scope, RACI matrix and the 6-week timeline.",
     "done", "high", -20, "u_demo_pm", "u_demo_pm", ["u_demo_dev", "u_demo_ux", "u_demo_qa"], []),
    ("t_demo_2", "ws_demo", "Write user stories and acceptance criteria for Must features",
     "Given/When/Then criteria for the 5 Must features, walked through at the Monday stand-up.",
     "done", "high", -14, "u_demo_qa", "u_demo_pm", ["u_demo_dev"], []),
    ("t_demo_3", "ws_demo", "Implement sign-up, sign-in and user profile",
     "Register, sign in, edit the profile. Passwords hashed with bcrypt, sessions expire after 30 days.",
     "done", "critical", -6, "u_demo_dev", "u_demo_pm", ["u_demo_ux"], ["u_demo_qa"]),
    ("t_demo_4", "ws_demo", "Implement group workspace with invite codes",
     "Create a workspace, share its TP-XXXX invite code, at most 6 members. Waiting for code review by Aruzhan.",
     "review", "critical", 1, "u_demo_dev", "u_demo_pm", ["u_demo_ux"], []),
    ("t_demo_5", "ws_demo", "Kanban board with RACI tags and due dates",
     "Four columns with drag & drop, R/A chips on every card, overdue and next-24h highlights. "
     "Slipped a day: the RACI picker needed a second design pass.",
     "in_progress", "critical", -1, "u_demo_dev", "u_demo_pm", ["u_demo_ux"], ["u_demo_qa"]),
    ("t_demo_6", "ws_demo", "Usability test of the main flow with 5 students",
     "Five students from another group run sign-up → join → create a task. Success: 4 of 5 finish without help.",
     "todo", "high", 7, "u_demo_qa", "u_demo_pm", ["u_demo_ux"], ["u_demo_dev"]),
    ("t_demo_7", "ws_demo", "Prepare final demo script",
     "10-minute walkthrough for the defense: board → RACI → deadlines → peer review → instructor view.",
     "todo", "medium", 12, "u_demo_pm", "u_demo_pm", ["u_demo_dev", "u_demo_ux", "u_demo_qa"], []),

    ("t_demo2_1", "ws_demo2", "Interview 8 students about canteen queues",
     "Lunch-break interviews in the main building; top pain: 15+ minutes in line between classes.",
     "done", "high", -18, "u_demo2_ux", "u_demo2_pm", ["u_demo2_dev"], []),
    ("t_demo2_2", "ws_demo2", "Menu API with daily dishes and prices",
     "Canteen staff update the menu from a simple form; the app reads it every morning.",
     "done", "critical", -9, "u_demo2_dev", "u_demo2_pm", ["u_demo2_ux"], []),
    ("t_demo2_3", "ws_demo2", "Clickable prototype of the pre-order flow",
     "Figma: pick dishes → choose a pickup slot → pay at the counter. Tested with 3 classmates.",
     "done", "high", -4, "u_demo2_pm", "u_demo2_ux", ["u_demo2_dev"], []),
    ("t_demo2_4", "ws_demo2", "Pickup slots: 10-minute windows with a capacity limit",
     "At most 20 orders per slot so the counter is never overloaded.",
     "in_progress", "high", 3, "u_demo2_dev", "u_demo2_pm", ["u_demo2_ux"], []),
    ("t_demo2_5", "ws_demo2", "Pilot with the canteen on Friday",
     "One lunch break, paper backup ready. Measure: average wait time before and after.",
     "todo", "medium", 9, "u_demo2_pm", "u_demo2_pm", ["u_demo2_dev", "u_demo2_ux"], []),
]

# workspace, sprint, reviewer, reviewee, technical, communication, reliability, comment
_S1 = "Sprint 1"
_S2 = "Sprint 2"
REVIEWS = [
    # Team 11, Sprint 1 (closed): everyone reviewed everyone.
    ("ws_demo", _S1, "u_demo_pm", "u_demo_dev", 5, 4, 4, "Auth was ready two days early. Please post blockers in the chat sooner."),
    ("ws_demo", _S1, "u_demo_pm", "u_demo_ux", 4, 5, 5, "Wireframes made the scope discussion with the sponsor much easier."),
    ("ws_demo", _S1, "u_demo_pm", "u_demo_qa", 4, 4, 5, "Acceptance criteria were clear and on time."),
    ("ws_demo", _S1, "u_demo_dev", "u_demo_pm", 4, 5, 5, "Stand-ups stay short and useful. Keep the backlog this tidy."),
    ("ws_demo", _S1, "u_demo_dev", "u_demo_ux", 4, 4, 4, "Designs were easy to build; a few states (empty, error) were missing."),
    ("ws_demo", _S1, "u_demo_dev", "u_demo_qa", 5, 4, 4, "Found the session bug before the demo — thank you."),
    ("ws_demo", _S1, "u_demo_ux", "u_demo_pm", 5, 5, 4, "Great with the sponsor. The sprint goal changed once mid-sprint, though."),
    ("ws_demo", _S1, "u_demo_ux", "u_demo_dev", 5, 3, 4, "Strong code. More comments in pull requests would help me review the UI."),
    ("ws_demo", _S1, "u_demo_ux", "u_demo_qa", 4, 5, 4, "Test notes with screenshots are very helpful."),
    ("ws_demo", _S1, "u_demo_qa", "u_demo_pm", 4, 5, 5, "Always knows who does what. RACI on every task helps a lot."),
    ("ws_demo", _S1, "u_demo_qa", "u_demo_dev", 5, 3, 4, "Fast fixes. Please reply in the chat when a bug is picked up."),
    ("ws_demo", _S1, "u_demo_qa", "u_demo_ux", 4, 4, 5, ""),
    # Team 11, Sprint 2 (current): 4 of 12 so far.
    ("ws_demo", _S2, "u_demo_qa", "u_demo_pm", 5, 5, 4, "Kept us focused when the board task slipped."),
    ("ws_demo", _S2, "u_demo_qa", "u_demo_dev", 4, 3, 3, "The board slipped a day; tell the team earlier next time."),
    ("ws_demo", _S2, "u_demo_qa", "u_demo_ux", 5, 4, 4, "The RACI picker redesign is much clearer."),
    ("ws_demo", _S2, "u_demo_ux", "u_demo_pm", 4, 5, 5, ""),
    # Campus Eats, both sprints complete.
    *[("ws_demo2", s, r, e, *scores, comment) for s, rows in {
        _S1: [("u_demo2_pm", "u_demo2_dev", (4, 4, 5), "Menu API works reliably."),
              ("u_demo2_pm", "u_demo2_ux", (5, 4, 4), "Interview notes were excellent."),
              ("u_demo2_dev", "u_demo2_pm", (4, 5, 4), ""),
              ("u_demo2_dev", "u_demo2_ux", (4, 4, 4), "Clear personas."),
              ("u_demo2_ux", "u_demo2_pm", (4, 5, 5), "Good planning."),
              ("u_demo2_ux", "u_demo2_dev", (5, 4, 4), "")],
        _S2: [("u_demo2_pm", "u_demo2_dev", (5, 4, 5), "Slots logic is solid."),
              ("u_demo2_pm", "u_demo2_ux", (5, 5, 4), "The prototype convinced the canteen manager."),
              ("u_demo2_dev", "u_demo2_pm", (4, 5, 5), ""),
              ("u_demo2_dev", "u_demo2_ux", (5, 4, 5), ""),
              ("u_demo2_ux", "u_demo2_pm", (5, 5, 5), "Organised the pilot really well."),
              ("u_demo2_ux", "u_demo2_dev", (4, 4, 5), "")],
    }.items() for r, e, scores, comment in rows],
]
