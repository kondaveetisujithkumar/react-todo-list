
import { useState, useEffect, useRef } from "react";
import "./App.css";

import Auth from "./components/Auth";
import Workspace from "./components/Workspace";
import { supabase } from "./lib/supabaseClient";

// Main application
function App() {
  const [session, setSession] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [isRecovery, setIsRecovery] = useState(false);

  // Check whether a user is already logged in
  useEffect(() => {
    let mounted = true;

    async function checkSession() {
      const { data, error } = await supabase.auth.getSession();

      if (mounted) {
        if (error) {
          console.error(error.message);
        }

        setSession(data?.session ?? null);
        setCheckingSession(false);
      }
    }

    checkSession();

    // Listen for login and logout changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (event === "PASSWORD_RECOVERY") {
        setIsRecovery(true);
      } else if (event === "SIGNED_OUT") {
        setIsRecovery(false);
      }
      setSession(newSession);
      setCheckingSession(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Show loading while checking login
  if (checkingSession) {
    return <p>Checking login...</p>;
  }

  // Show login / recovery page if user is not logged in or resetting password
  if (!session || isRecovery) {
    return (
      <Auth
        isRecovery={isRecovery}
        onRecoveryComplete={() => setIsRecovery(false)}
      />
    );
  }

  // Show dashboard after login
  return <Dashboard user={session.user} />;
}

// Existing To-Do dashboard
function Dashboard({ user }) {
  const userId = user.id;

  // Workspace navigation state
  const [showWorkspaces, setShowWorkspaces] = useState(false);
  const [targetWorkspaceId, setTargetWorkspaceId] = useState(null);
  const [workspaceRefreshKey, setWorkspaceRefreshKey] = useState(0);
  const [newAssignedTasks, setNewAssignedTasks] = useState([]);
  const [showTaskPopup, setShowTaskPopup] = useState(false);
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const [showApprovalPopup, setShowApprovalPopup] = useState(false);
  const [reviewingTaskId, setReviewingTaskId] = useState(null);
  const [approvalError, setApprovalError] = useState("");
  const dismissedApprovalIdsRef = useRef(new Set());

  // Task states - separate storage for each user
  const [tasks, setTasks] = useState(() => {
    try {
      return JSON.parse(
        localStorage.getItem(`myTasks_${userId}`)
      ) || [];
    } catch {
      return [];
    }
  });

  const [input, setInput] = useState("");
  const [filter, setFilter] = useState("all");

  // User details form states
  const [formData, setFormData] = useState(() => {
    try {
      return JSON.parse(
        localStorage.getItem(`userDetails_${userId}`)
      ) || {
        name: user.user_metadata?.full_name || "",
        phone: "",
        email: user.email || "",
        blocker: ""
      };
    } catch {
      return {
        name: user.user_metadata?.full_name || "",
        phone: "",
        email: user.email || "",
        blocker: ""
      };
    }
  });

  const [savedDetails, setSavedDetails] = useState(() => {
    try {
      return JSON.parse(
        localStorage.getItem(`userDetails_${userId}`)
      );
    } catch {
      return null;
    }
  });

  // Save tasks for this logged-in user
  useEffect(() => {
    localStorage.setItem(
      `myTasks_${userId}`,
      JSON.stringify(tasks)
    );
  }, [tasks, userId]);

  // Handle form input changes
  function handleFormChange(e) {
    const { name, value } = e.target;

    setFormData((previousData) => ({
      ...previousData,
      [name]: value
    }));
  }

  // Submit user details
  function handleFormSubmit(e) {
    e.preventDefault();

    const details = { ...formData };

    localStorage.setItem(
      `userDetails_${userId}`,
      JSON.stringify(details)
    );

    setSavedDetails(details);

    alert("Form submitted successfully!");
  }

  // Add task
  function addTask(e) {
    e.preventDefault();

    if (!input.trim()) return;

    const newTask = {
      id: crypto.randomUUID(),
      text: input.trim(),
      completed: false
    };

    setTasks((previousTasks) => [
      ...previousTasks,
      newTask
    ]);

    setInput("");
  }

  // Complete or activate task
  function toggleTask(id) {
    setTasks((previousTasks) =>
      previousTasks.map((task) =>
        task.id === id
          ? { ...task, completed: !task.completed }
          : task
      )
    );
  }

  // Delete task
  function deleteTask(id) {
    setTasks((previousTasks) =>
      previousTasks.filter((task) => task.id !== id)
    );
  }

  // Filter tasks
  const filteredTasks = tasks.filter((task) => {
    if (filter === "active") return !task.completed;
    if (filter === "completed") return task.completed;
    return true;
  });

  const completedCount = tasks.filter(
    (task) => task.completed
  ).length;

  const pendingCount = tasks.length - completedCount;

  // Check for newly assigned tasks and pending admin approval requests
  useEffect(() => {
    let active = true;

    function getSeenTaskIds() {
      try {
        return new Set(
          JSON.parse(localStorage.getItem(`seenAssignedTasks_${userId}`)) || []
        );
      } catch {
        return new Set();
      }
    }

    async function fetchWorkspaceNames(workspaceIds) {
      if (workspaceIds.length === 0) return {};
      const { data: workspaces } = await supabase
        .from("workspaces")
        .select("id, name")
        .in("id", workspaceIds);

      if (!workspaces) return {};
      return Object.fromEntries(workspaces.map((ws) => [ws.id, ws.name]));
    }

    async function checkNewAssignedTasks() {
      const { data: assigned, error } = await supabase
        .from("tasks")
        .select(
          "id, workspace_id, title, description, status, due_date, created_at"
        )
        .eq("assigned_to", userId)
        .neq("status", "pending_approval")
        .neq("status", "rejected")
        .order("created_at", { ascending: false });

      if (error || !active || !assigned) return;

      const seenIds = getSeenTaskIds();
      const unseen = assigned.filter(
        (task) =>
          task.status !== "done" &&
          task.status !== "completed" &&
          !seenIds.has(task.id)
      );

      if (unseen.length === 0) return;

      const workspaceIds = [
        ...new Set(unseen.map((task) => task.workspace_id).filter(Boolean)),
      ];
      const workspaceNames = await fetchWorkspaceNames(workspaceIds);

      if (!active) return;

      setNewAssignedTasks(
        unseen.map((task) => ({
          ...task,
          workspaceName: workspaceNames[task.workspace_id] || "Workspace",
        }))
      );
      setShowTaskPopup(true);
    }

    async function checkAdminTaskApprovals() {
      const { data: memberships, error: memberError } = await supabase
        .from("workspace_members")
        .select("workspace_id, role")
        .eq("user_id", userId);

      if (memberError || !active || !memberships) return;

      const adminWorkspaceIds = memberships
        .filter((member) => (member.role || "").toLowerCase() === "admin")
        .map((member) => member.workspace_id);

      if (adminWorkspaceIds.length === 0) {
        setPendingApprovals([]);
        setShowApprovalPopup(false);
        return;
      }

      const { data: pendingTasks, error: pendingError } = await supabase
        .from("tasks")
        .select(
          "id, workspace_id, title, description, status, assigned_to, created_by, due_date, created_at"
        )
        .in("workspace_id", adminWorkspaceIds)
        .eq("status", "pending_approval")
        .order("created_at", { ascending: false });

      if (pendingError || !active || !pendingTasks) return;

      const visibleApprovals = pendingTasks.filter(
        (task) => !dismissedApprovalIdsRef.current.has(task.id)
      );

      if (visibleApprovals.length === 0) {
        setPendingApprovals([]);
        setShowApprovalPopup(false);
        return;
      }

      const wsIds = [
        ...new Set(visibleApprovals.map((t) => t.workspace_id).filter(Boolean)),
      ];
      const [workspaceNames, memberLists] = await Promise.all([
        fetchWorkspaceNames(wsIds),
        Promise.all(
          wsIds.map(async (wsId) => {
            const { data } = await supabase.rpc("get_workspace_members", {
              p_workspace_id: wsId,
            });
            return data || [];
          })
        ),
      ]);

      if (!active) return;

      const memberLookup = {};
      for (const list of memberLists) {
        for (const member of list) {
          memberLookup[member.user_id] = member.full_name
            ? `${member.full_name} (${member.email})`
            : member.email;
        }
      }

      setPendingApprovals(
        visibleApprovals.map((task) => ({
          ...task,
          workspaceName: workspaceNames[task.workspace_id] || "Workspace",
          requesterName: memberLookup[task.created_by] || "Team Member",
          assigneeName: task.assigned_to
            ? memberLookup[task.assigned_to] || "Workspace Member"
            : "Unassigned",
        }))
      );
      setShowApprovalPopup(true);
    }

    function checkAllNotifications() {
      void checkNewAssignedTasks();
      void checkAdminTaskApprovals();
    }

    checkAllNotifications();

    const channel = supabase
      .channel(`task-notifications-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "tasks",
        },
        () => {
          checkAllNotifications();
        }
      )
      .subscribe();

    const handleFocus = () => checkAllNotifications();
    window.addEventListener("focus", handleFocus);
    const interval = setInterval(checkAllNotifications, 15000);

    return () => {
      active = false;
      window.removeEventListener("focus", handleFocus);
      clearInterval(interval);
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  function markNewTasksSeen() {
    try {
      const existing =
        JSON.parse(localStorage.getItem(`seenAssignedTasks_${userId}`)) || [];
      const merged = [
        ...new Set([
          ...existing,
          ...newAssignedTasks.map((task) => task.id),
        ]),
      ];
      localStorage.setItem(
        `seenAssignedTasks_${userId}`,
        JSON.stringify(merged)
      );
    } catch {
      // Ignore storage errors
    }
    setShowTaskPopup(false);
    setNewAssignedTasks([]);
  }

  function dismissApprovalPopup() {
    for (const task of pendingApprovals) {
      dismissedApprovalIdsRef.current.add(task.id);
    }
    setShowApprovalPopup(false);
    setApprovalError("");
  }

  async function handlePopupReviewTask(taskId, decision) {
    setReviewingTaskId(taskId);
    setApprovalError("");

    try {
      if (decision === "approved") {
        let { error: updateError } = await supabase
          .from("tasks")
          .update({
            status: "todo",
            updated_at: new Date().toISOString(),
          })
          .eq("id", taskId);

        if (updateError?.code === "23514") {
          const retry = await supabase
            .from("tasks")
            .update({
              status: "pending",
              updated_at: new Date().toISOString(),
            })
            .eq("id", taskId);
          updateError = retry.error;
        }

        if (updateError) throw updateError;
      } else {
        let { error: rejectError } = await supabase
          .from("tasks")
          .update({
            status: "rejected",
            updated_at: new Date().toISOString(),
          })
          .eq("id", taskId);

        if (rejectError?.code === "23514") {
          const del = await supabase.from("tasks").delete().eq("id", taskId);
          rejectError = del.error;
        }

        if (rejectError) throw rejectError;
      }

      setPendingApprovals((prev) => {
        const remaining = prev.filter((item) => item.id !== taskId);
        if (remaining.length === 0) {
          setShowApprovalPopup(false);
        }
        return remaining;
      });
      setWorkspaceRefreshKey((prev) => prev + 1);
    } catch (err) {
      setApprovalError(err.message);
    } finally {
      setReviewingTaskId(null);
    }
  }

  // Logout
  async function handleLogout() {
    const { error } = await supabase.auth.signOut();

    if (error) {
      alert(error.message);
    }
  }

  const approvalPopup =
    showApprovalPopup && pendingApprovals.length > 0 ? (
      <div className="task-popup-overlay" role="dialog" aria-modal="true">
        <div className="task-popup-card">
          <div className="task-popup-header">
            <h2>
              Task Approval Request{pendingApprovals.length > 1 ? "s" : ""} (
              {pendingApprovals.length})
            </h2>
          </div>

          <p className="task-popup-subtitle">
            {pendingApprovals.length === 1
              ? "A member proposed a task that needs your approval:"
              : `${pendingApprovals.length} member-proposed tasks need your approval:`}
          </p>

          {approvalError && (
            <p className="task-popup-error">{approvalError}</p>
          )}

          <div className="task-popup-list">
            {pendingApprovals.map((task) => {
              const isReviewing = reviewingTaskId === task.id;
              return (
                <div className="task-popup-item" key={task.id}>
                  <div className="task-popup-item-top">
                    <strong>{task.title}</strong>
                    <span className="task-popup-workspace">
                      {task.workspaceName}
                    </span>
                  </div>
                  {task.description && (
                    <p className="task-popup-desc">{task.description}</p>
                  )}
                  <div className="task-popup-meta">
                    <span>
                      <strong>Requested by:</strong> {task.requesterName}
                    </span>
                    <span>
                      <strong>Assign to:</strong> {task.assigneeName}
                    </span>
                    {task.due_date && (
                      <span>
                        <strong>Due:</strong> {task.due_date}
                      </span>
                    )}
                  </div>
                  <div className="task-popup-item-actions">
                    <button
                      type="button"
                      className="task-popup-approve"
                      disabled={isReviewing}
                      onClick={() =>
                        handlePopupReviewTask(task.id, "approved")
                      }
                    >
                      {isReviewing ? "Processing..." : "Approve"}
                    </button>
                    <button
                      type="button"
                      className="task-popup-reject"
                      disabled={isReviewing}
                      onClick={() =>
                        handlePopupReviewTask(task.id, "rejected")
                      }
                    >
                      Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="task-popup-actions">
            <button
              type="button"
              className="task-popup-primary"
              onClick={() => {
                const firstWorkspaceId = pendingApprovals[0]?.workspace_id;
                dismissApprovalPopup();
                setTargetWorkspaceId(firstWorkspaceId || null);
                setShowWorkspaces(true);
              }}
            >
              Open Workspace
            </button>
            <button
              type="button"
              className="task-popup-secondary"
              onClick={dismissApprovalPopup}
            >
              Dismiss
            </button>
          </div>
        </div>
      </div>
    ) : null;

  const assignedTaskPopup =
    !approvalPopup && showTaskPopup && newAssignedTasks.length > 0 ? (
      <div className="task-popup-overlay" role="dialog" aria-modal="true">
        <div className="task-popup-card">
          <div className="task-popup-header">
            <h2>
              New Task Assigned{newAssignedTasks.length > 1 ? "s" : ""} (
              {newAssignedTasks.length})
            </h2>
          </div>

          <p className="task-popup-subtitle">
            You have {newAssignedTasks.length} new workspace{" "}
            {newAssignedTasks.length === 1 ? "task" : "tasks"} assigned to you:
          </p>

          <div className="task-popup-list">
            {newAssignedTasks.map((task) => (
              <div className="task-popup-item" key={task.id}>
                <div className="task-popup-item-top">
                  <strong>{task.title}</strong>
                  <span className="task-popup-workspace">
                    {task.workspaceName}
                  </span>
                </div>
                {task.description && (
                  <p className="task-popup-desc">{task.description}</p>
                )}
                {task.due_date && (
                  <span className="task-popup-due">Due: {task.due_date}</span>
                )}
              </div>
            ))}
          </div>

          <div className="task-popup-actions">
            <button
              type="button"
              className="task-popup-primary"
              onClick={() => {
                const firstWorkspaceId = newAssignedTasks[0]?.workspace_id;
                markNewTasksSeen();
                setTargetWorkspaceId(firstWorkspaceId || null);
                setShowWorkspaces(true);
              }}
            >
              Open Workspace
            </button>
            <button
              type="button"
              className="task-popup-secondary"
              onClick={markNewTasksSeen}
            >
              Dismiss
            </button>
          </div>
        </div>
      </div>
    ) : null;

  // Show workspace page
  if (showWorkspaces) {
    return (
      <>
        <Workspace
          initialWorkspaceId={targetWorkspaceId}
          refreshKey={workspaceRefreshKey}
          onBack={() => {
            setShowWorkspaces(false);
            setTargetWorkspaceId(null);
          }}
        />
        {approvalPopup}
        {assignedTaskPopup}
      </>
    );
  }

  return (
    <div className="app">
      {approvalPopup}
      {assignedTaskPopup}
      <div className="container">

        {/* HEADER */}
        <header className="header">
          <div>
            <h1>My Tasks</h1>
            <p>Stay organised. Get things done.</p>
            <p>Logged in as: {user.email}</p>
          </div>

          <div style={{
            display: "flex",
            gap: "10px",
            alignItems: "center",
            flexWrap: "wrap"
          }}>
            <button
              type="button"
              onClick={() => setShowWorkspaces(true)}
              style={{
                padding: "10px 18px",
                background: "#3563e9",
                color: "white",
                border: "none",
                borderRadius: "8px",
                cursor: "pointer"
              }}
            >
              Workspaces
            </button>

            <button
              type="button"
              onClick={handleLogout}
              style={{
                padding: "10px 18px",
                background: "#dc3545",
                color: "white",
                border: "none",
                borderRadius: "8px",
                cursor: "pointer"
              }}
            >
              Logout
            </button>
          </div>
        </header>

        {/* USER DETAILS FORM */}
        <section className="details-section">
          <h2>User Details</h2>
          <p>Enter your details and mention any blockers.</p>

          <form
            onSubmit={handleFormSubmit}
            className="details-form"
          >
            <div className="form-group">
              <label htmlFor="name">Full Name</label>
              <input
                id="name"
                name="name"
                type="text"
                placeholder="Enter your name"
                value={formData.name}
                onChange={handleFormChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="phone">Phone Number</label>
              <input
                id="phone"
                name="phone"
                type="tel"
                placeholder="Enter phone number"
                value={formData.phone}
                onChange={handleFormChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="email">Email Address</label>
              <input
                id="email"
                name="email"
                type="email"
                placeholder="Enter email address"
                value={formData.email}
                onChange={handleFormChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="blocker">Blocker</label>
              <textarea
                id="blocker"
                name="blocker"
                placeholder="What is preventing you from completing your work?"
                value={formData.blocker}
                onChange={handleFormChange}
                rows="3"
              />
            </div>

            <button
              type="submit"
              className="submit-button"
            >
              Submit Details
            </button>
          </form>

          {savedDetails && (
            <div className="saved-details">
              <h3>Submitted Details</h3>
              <p>
                <strong>Name:</strong> {savedDetails.name}
              </p>
              <p>
                <strong>Phone:</strong> {savedDetails.phone}
              </p>
              <p>
                <strong>Email:</strong> {savedDetails.email}
              </p>
              <p>
                <strong>Blocker:</strong>{" "}
                {savedDetails.blocker || "None"}
              </p>
            </div>
          )}
        </section>

        {/* TASK STATISTICS */}
        <div className="stats">
          <div className="stat-card">
            <h2>{tasks.length}</h2>
            <p>Total Tasks</p>
          </div>

          <div className="stat-card">
            <h2>{completedCount}</h2>
            <p>Completed</p>
          </div>

          <div className="stat-card">
            <h2>{pendingCount}</h2>
            <p>Pending</p>
          </div>
        </div>

        {/* ADD TASK FORM */}
        <form onSubmit={addTask} className="task-form">
          <input
            type="text"
            placeholder="Enter your task..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />

          <button type="submit">+ Add Task</button>
        </form>

        {/* FILTERS */}
        <div className="filters">
          <button
            className={filter === "all" ? "selected" : ""}
            onClick={() => setFilter("all")}
          >
            All
          </button>

          <button
            className={filter === "active" ? "selected" : ""}
            onClick={() => setFilter("active")}
          >
            Active
          </button>

          <button
            className={filter === "completed" ? "selected" : ""}
            onClick={() => setFilter("completed")}
          >
            Completed
          </button>
        </div>

        {/* TASK LIST */}
        <div className="task-list">
          {filteredTasks.length === 0 ? (
            <p className="empty">
              No tasks found. Add your first task!
            </p>
          ) : (
            filteredTasks.map((task) => (
              <div className="task-item" key={task.id}>
                <input
                  type="checkbox"
                  checked={task.completed}
                  onChange={() => toggleTask(task.id)}
                />

                <span className={task.completed ? "done" : ""}>
                  {task.text}
                </span>

                <button
                  className="delete"
                  onClick={() => deleteTask(task.id)}
                >
                  Delete
                </button>
              </div>
            ))
          )}
        </div>

      </div>
    </div>
  );
}

export default App;
