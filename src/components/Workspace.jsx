
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import "./workspace.css";

function Workspace({ onBack, initialWorkspaceId = null, refreshKey = 0 }) {
  const [user, setUser] = useState(null);
  const [myWorkspaces, setMyWorkspaces] = useState([]);
  const [publicWorkspaces, setPublicWorkspaces] = useState([]);
  const [myRequests, setMyRequests] = useState([]);
  const [adminRequests, setAdminRequests] = useState([]);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isPublic, setIsPublic] = useState(true);

  const [selectedWorkspace, setSelectedWorkspace] = useState(null);
  const [workspaceMembers, setWorkspaceMembers] = useState([]);
  const [workspaceTasks, setWorkspaceTasks] = useState([]);
  const [memberEmail, setMemberEmail] = useState("");

  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskAssignee, setTaskAssignee] = useState("");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [taskFilter, setTaskFilter] = useState("all");
  const [editingBlockerId, setEditingBlockerId] = useState(null);
  const [blockerDraft, setBlockerDraft] = useState("");

  const [loading, setLoading] = useState(true);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [creating, setCreating] = useState(false);
  const [creatingTask, setCreatingTask] = useState(false);
  const [addingMember, setAddingMember] = useState(false);
  const [updatingTaskId, setUpdatingTaskId] = useState(null);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const openedInitialRef = useRef(false);

  const fetchWorkspacesData = useCallback(async () => {
    try {
      const {
        data: { user: currentUser },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError) throw userError;
      if (!currentUser) throw new Error("Please log in again.");

      setUser(currentUser);

      const { data: memberships, error: memberError } = await supabase
        .from("workspace_members")
        .select("workspace_id, role, user_id")
        .eq("user_id", currentUser.id);

      if (memberError) throw memberError;

      const memberIds = (memberships || []).map(
        (member) => member.workspace_id
      );

      let joined = [];

      if (memberIds.length > 0) {
        const { data, error: workspaceError } = await supabase
          .from("workspaces")
          .select("id, name, description, is_public")
          .in("id", memberIds);

        if (workspaceError) throw workspaceError;

        joined = (data || []).map((workspace) => ({
          ...workspace,
          role: (
            memberships.find(
              (member) => member.workspace_id === workspace.id
            )?.role || "member"
          ).toLowerCase(),
        }));
      }

      setMyWorkspaces(joined);

      const { data: publicData, error: publicError } = await supabase
        .from("workspaces")
        .select("id, name, description, is_public")
        .eq("is_public", true)
        .order("name");

      if (publicError) throw publicError;

      setPublicWorkspaces(publicData || []);

      const { data: requestData, error: requestError } = await supabase
        .from("join_requests")
        .select("id, workspace_id, status, requested_at")
        .eq("user_id", currentUser.id)
        .order("requested_at", { ascending: false });

      if (requestError) throw requestError;

      setMyRequests(requestData || []);

      const adminIds = (memberships || [])
        .filter((member) => (member.role || "").toLowerCase() === "admin")
        .map((member) => member.workspace_id);

      if (adminIds.length > 0) {
        const { data: pending, error: pendingError } = await supabase
          .from("join_requests")
          .select("id, workspace_id, user_id, status, requested_at")
          .in("workspace_id", adminIds)
          .eq("status", "pending")
          .order("requested_at", { ascending: true });

        if (pendingError) throw pendingError;

        setAdminRequests(pending || []);
      } else {
        setAdminRequests([]);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadWorkspaces = useCallback(async () => {
    setLoading(true);
    setError("");
    await fetchWorkspacesData();
  }, [fetchWorkspacesData]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchWorkspacesData();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchWorkspacesData]);

  async function handleCreateWorkspace(e) {
    e.preventDefault();
    setCreating(true);
    setMessage("");
    setError("");

    try {
      const { error: createError } = await supabase.rpc(
        "create_workspace",
        {
          p_name: name.trim(),
          p_description: description.trim(),
          p_is_public: isPublic,
        }
      );

      if (createError) throw createError;

      setName("");
      setDescription("");
      setIsPublic(true);
      setMessage("Workspace created successfully!");

      await loadWorkspaces();
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  }

  async function handleJoinRequest(workspaceId) {
    setMessage("");
    setError("");

    try {
      const { error: requestError } = await supabase
        .from("join_requests")
        .insert({
          workspace_id: workspaceId,
          user_id: user.id,
          status: "pending",
        });

      if (requestError) throw requestError;

      setMessage("Your join request was sent to the workspace admin.");
      await loadWorkspaces();
    } catch (err) {
      if (err.code === "23505") {
        setError("You have already requested to join this workspace.");
      } else {
        setError(err.message);
      }
    }
  }

  async function handleReviewRequest(requestId, decision) {
    setMessage("");
    setError("");

    try {
      const { error: reviewError } = await supabase.rpc(
        "review_join_request",
        {
          p_request_id: requestId,
          p_decision: decision,
        }
      );

      if (reviewError) throw reviewError;

      setMessage(
        decision === "approved"
          ? "Membership request approved."
          : "Membership request rejected."
      );

      await loadWorkspaces();
    } catch (err) {
      setError(err.message);
    }
  }

  const loadWorkspaceTasks = useCallback(async (workspaceId) => {
    setLoadingTasks(true);

    const { data, error: tasksError } = await supabase
      .from("tasks")
      .select(
        "id, workspace_id, title, description, status, assigned_to, created_by, due_date, blocker, created_at, updated_at"
      )
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false });

    if (tasksError) {
      setError(tasksError.message);
    } else {
      setWorkspaceTasks(data || []);
    }

    setLoadingTasks(false);
  }, []);

  // Open a workspace and load its members and tasks
  const openWorkspace = useCallback(
    async (workspace) => {
      setSelectedWorkspace(workspace);
      setWorkspaceMembers([]);
      setWorkspaceTasks([]);
      setMemberEmail("");
      setTaskTitle("");
      setTaskDescription("");
      setTaskAssignee("");
      setTaskDueDate("");
      setTaskFilter("all");
      setEditingBlockerId(null);
      setBlockerDraft("");
      setMessage("");
      setError("");
      setLoadingMembers(true);

      const [membersResult] = await Promise.all([
        supabase.rpc("get_workspace_members", {
          p_workspace_id: workspace.id,
        }),
        loadWorkspaceTasks(workspace.id),
      ]);

      if (membersResult.error) {
        setError(membersResult.error.message);
      } else {
        const membersList = membersResult.data || [];
        setWorkspaceMembers(membersList);
        const myRecord = membersList.find(
          (member) => member.user_id === user?.id
        );
        if (myRecord?.role) {
          setSelectedWorkspace((prev) =>
            prev && prev.id === workspace.id
              ? { ...prev, role: myRecord.role.toLowerCase() }
              : prev
          );
        }
      }

      setLoadingMembers(false);
    },
    [loadWorkspaceTasks, user?.id]
  );

  useEffect(() => {
    if (
      initialWorkspaceId &&
      !openedInitialRef.current &&
      myWorkspaces.length > 0
    ) {
      const target = myWorkspaces.find((w) => w.id === initialWorkspaceId);
      if (target) {
        const timer = setTimeout(() => {
          openedInitialRef.current = true;
          void openWorkspace(target);
        }, 0);
        return () => clearTimeout(timer);
      }
    }
  }, [initialWorkspaceId, myWorkspaces, openWorkspace]);

  useEffect(() => {
    if (!selectedWorkspace?.id) return;
    let active = true;

    async function refreshTasksQuietly() {
      const { data, error: tasksError } = await supabase
        .from("tasks")
        .select(
          "id, workspace_id, title, description, status, assigned_to, created_by, due_date, blocker, created_at, updated_at"
        )
        .eq("workspace_id", selectedWorkspace.id)
        .order("created_at", { ascending: false });

      if (!active || tasksError || !data) return;
      setWorkspaceTasks(data);
    }

    if (refreshKey > 0) {
      void refreshTasksQuietly();
    }

    const channel = supabase
      .channel(`workspace-tasks-${selectedWorkspace.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "tasks",
          filter: `workspace_id=eq.${selectedWorkspace.id}`,
        },
        () => {
          void refreshTasksQuietly();
        }
      )
      .subscribe();

    const handleFocus = () => void refreshTasksQuietly();
    window.addEventListener("focus", handleFocus);
    const interval = setInterval(() => void refreshTasksQuietly(), 15000);

    return () => {
      active = false;
      window.removeEventListener("focus", handleFocus);
      clearInterval(interval);
      void supabase.removeChannel(channel);
    };
  }, [selectedWorkspace?.id, refreshKey]);

  function getSelectedWorkspaceIsAdmin() {
    if (!selectedWorkspace) return false;
    const myMemberRecord = workspaceMembers.find(
      (member) => member.user_id === user?.id
    );
    const effectiveRole = (
      myMemberRecord?.role ||
      selectedWorkspace.role ||
      "member"
    ).toLowerCase();
    return effectiveRole === "admin";
  }

  // Create a workspace task (active immediately for admins, pending approval for members)
  async function handleCreateTask(e) {
    e.preventDefault();

    if (!selectedWorkspace || !taskTitle.trim()) return;

    const isAdmin = getSelectedWorkspaceIsAdmin();
    setCreatingTask(true);
    setMessage("");
    setError("");

    const basePayload = {
      workspace_id: selectedWorkspace.id,
      title: taskTitle.trim(),
      description: taskDescription.trim() || null,
      assigned_to: taskAssignee || null,
      created_by: user.id,
      due_date: taskDueDate || null,
    };

    try {
      let insertError;

      if (isAdmin) {
        ({ error: insertError } = await supabase
          .from("tasks")
          .insert(basePayload));

        if (insertError?.code === "23502") {
          for (const fallbackStatus of ["todo", "pending"]) {
            const retry = await supabase
              .from("tasks")
              .insert({ ...basePayload, status: fallbackStatus });
            insertError = retry.error;
            if (!insertError) break;
          }
        }
      } else {
        ({ error: insertError } = await supabase
          .from("tasks")
          .insert({ ...basePayload, status: "pending_approval" }));

        if (insertError?.code === "42501" || insertError?.code === "23514") {
          throw new Error(
            "Database permission or status check on 'tasks' needs to allow member task proposals (status 'pending_approval')."
          );
        }
      }

      if (insertError) throw insertError;

      setTaskTitle("");
      setTaskDescription("");
      setTaskAssignee("");
      setTaskDueDate("");
      setMessage(
        isAdmin
          ? basePayload.assigned_to
            ? "Task created and assigned successfully!"
            : "Task created successfully!"
          : "Task request submitted for admin approval!"
      );

      await loadWorkspaceTasks(selectedWorkspace.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setCreatingTask(false);
    }
  }

  async function handleReviewTask(taskId, decision) {
    setUpdatingTaskId(taskId);
    setMessage("");
    setError("");

    try {
      if (decision === "approved") {
        const defaultActiveStatus = getStatusOptions()[0].value;
        const alternate = defaultActiveStatus === "todo" ? "pending" : "todo";
        let { error: updateError } = await supabase
          .from("tasks")
          .update({
            status: defaultActiveStatus,
            updated_at: new Date().toISOString(),
          })
          .eq("id", taskId);

        if (updateError?.code === "23514") {
          const retry = await supabase
            .from("tasks")
            .update({
              status: alternate,
              updated_at: new Date().toISOString(),
            })
            .eq("id", taskId);
          updateError = retry.error;
        }

        if (updateError) throw updateError;
        setMessage("Task approved and added to workspace tasks.");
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
        setMessage("Task request rejected.");
      }

      await loadWorkspaceTasks(selectedWorkspace.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setUpdatingTaskId(null);
    }
  }

  async function updateTaskFields(taskId, fields, successMessage) {
    setUpdatingTaskId(taskId);
    setMessage("");
    setError("");

    try {
      const { error: updateError } = await supabase
        .from("tasks")
        .update({ ...fields, updated_at: new Date().toISOString() })
        .eq("id", taskId);

      if (updateError) throw updateError;

      if (successMessage) setMessage(successMessage);
      await loadWorkspaceTasks(selectedWorkspace.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setUpdatingTaskId(null);
    }
  }

  async function handleUpdateTaskStatus(taskId, nextStatus) {
    setUpdatingTaskId(taskId);
    setMessage("");
    setError("");

    const alternateStatus = {
      todo: "pending",
      pending: "todo",
      done: "completed",
      completed: "done",
    };

    try {
      let { error: updateError } = await supabase
        .from("tasks")
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq("id", taskId);

      if (updateError?.code === "23514" && alternateStatus[nextStatus]) {
        const retry = await supabase
          .from("tasks")
          .update({
            status: alternateStatus[nextStatus],
            updated_at: new Date().toISOString(),
          })
          .eq("id", taskId);
        updateError = retry.error;
      }

      if (updateError) throw updateError;

      await loadWorkspaceTasks(selectedWorkspace.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setUpdatingTaskId(null);
    }
  }

  async function handleSaveBlocker(taskId) {
    await updateTaskFields(
      taskId,
      { blocker: blockerDraft.trim() || null },
      "Blocker updated."
    );
    setEditingBlockerId(null);
    setBlockerDraft("");
  }

  async function handleDeleteTask(taskId) {
    setUpdatingTaskId(taskId);
    setMessage("");
    setError("");

    try {
      const { error: deleteError } = await supabase
        .from("tasks")
        .delete()
        .eq("id", taskId);

      if (deleteError) throw deleteError;

      setMessage("Task deleted.");
      await loadWorkspaceTasks(selectedWorkspace.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setUpdatingTaskId(null);
    }
  }

  function getMemberLabel(userId) {
    if (!userId) return "Unassigned";
    const member = workspaceMembers.find((item) => item.user_id === userId);
    if (!member) return "Workspace Member";
    return member.full_name
      ? `${member.full_name} (${member.email})`
      : member.email;
  }

  function getStatusOptions() {
    const usesPendingVocabulary = workspaceTasks.some(
      (task) => task.status === "pending" || task.status === "completed"
    );
    if (usesPendingVocabulary) {
      return [
        { value: "pending", label: "Pending" },
        { value: "in_progress", label: "In Progress" },
        { value: "completed", label: "Completed" },
      ];
    }
    return [
      { value: "todo", label: "To Do" },
      { value: "in_progress", label: "In Progress" },
      { value: "done", label: "Done" },
    ];
  }

  function getCompletedStatusValue() {
    const options = getStatusOptions();
    return options[options.length - 1].value;
  }

  function isTaskCompleted(status) {
    return status === "done" || status === "completed";
  }

  function formatStatusLabel(status) {
    if (!status) return "To Do";
    return status.replace(/_/g, " ");
  }

  // Admin adds an existing registered user
  async function handleAddMember(e) {
    e.preventDefault();

    if (!selectedWorkspace || !memberEmail.trim()) return;

    setAddingMember(true);
    setMessage("");
    setError("");

    try {
      const { error: addError } = await supabase.rpc(
        "add_workspace_member_by_email",
        {
          p_workspace_id: selectedWorkspace.id,
          p_email: memberEmail.trim(),
        }
      );

      if (addError) throw addError;

      setMessage("Member added successfully!");
      setMemberEmail("");

      await openWorkspace(selectedWorkspace);
      await loadWorkspaces();
    } catch (err) {
      setError(err.message);
    } finally {
      setAddingMember(false);
    }
  }

  function getRequestStatus(workspaceId) {
    return myRequests.find(
      (request) => request.workspace_id === workspaceId
    )?.status;
  }

  if (loading) {
    return <div className="workspace-page">Loading workspaces...</div>;
  }

  // WORKSPACE MEMBER MANAGEMENT VIEW
  if (selectedWorkspace) {
    const isAdmin = getSelectedWorkspaceIsAdmin();

    return (
      <div className="workspace-page">
        <div className="workspace-header">
          <div>
            <h1>{selectedWorkspace.name}</h1>
            <p>
              {selectedWorkspace.description ||
                "Manage your workspace members."}
            </p>
          </div>

          <button
            className="workspace-back"
            onClick={() => {
              setSelectedWorkspace(null);
              setMessage("");
              setError("");
            }}
          >
            Back to Workspaces
          </button>
        </div>

        {message && <div className="workspace-success">{message}</div>}
        {error && <div className="workspace-error">{error}</div>}

        <section className="workspace-section">
          <h2>Workspace Members</h2>

          {isAdmin && (
            <form onSubmit={handleAddMember} className="add-member-form">
              <label>Add an existing registered user</label>

              <div className="add-member-row">
                <input
                  type="email"
                  value={memberEmail}
                  onChange={(e) => setMemberEmail(e.target.value)}
                  placeholder="Enter member's registered email"
                  required
                />

                <button type="submit" disabled={addingMember}>
                  {addingMember ? "Adding..." : "Add Member"}
                </button>
              </div>

              <p className="workspace-hint">
                The user must already have an account in this application.
              </p>
            </form>
          )}

          {loadingMembers ? (
            <p>Loading members...</p>
          ) : workspaceMembers.length === 0 ? (
            <p>No members found.</p>
          ) : (
            <div className="member-list">
              {workspaceMembers.map((member) => (
                <article className="member-card" key={member.user_id}>
                  <div className="member-avatar">
                    {(member.full_name || member.email || "U")
                      .charAt(0)
                      .toUpperCase()}
                  </div>

                  <div className="member-details">
                    <strong>{member.full_name || "Team Member"}</strong>
                    <span>{member.email}</span>
                  </div>

                  <span
                    className={`member-role ${
                      member.role === "admin" ? "admin-role" : ""
                    }`}
                  >
                    {member.role}
                  </span>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="workspace-section">
          <div className="tasks-section-header">
            <h2>Tasks</h2>

            <div className="task-filter-tabs">
              <button
                type="button"
                className={taskFilter === "all" ? "active-filter" : "filter-btn"}
                onClick={() => setTaskFilter("all")}
              >
                All (
                {
                  workspaceTasks.filter(
                    (task) => task.status !== "pending_approval"
                  ).length
                }
                )
              </button>
              <button
                type="button"
                className={taskFilter === "mine" ? "active-filter" : "filter-btn"}
                onClick={() => setTaskFilter("mine")}
              >
                Assigned to Me (
                {
                  workspaceTasks.filter(
                    (task) =>
                      task.status !== "pending_approval" &&
                      task.assigned_to === user?.id
                  ).length
                }
                )
              </button>
            </div>
          </div>

          <form onSubmit={handleCreateTask} className="create-task-form">
            <h3>
              {isAdmin
                ? "Create & Assign Task"
                : "Suggest a Task (Requires Admin Approval)"}
            </h3>

            {!isAdmin && (
              <p className="workspace-hint">
                You can assign a task to another member, and it will go live once
                the workspace admin approves it.
              </p>
            )}

            <label htmlFor="workspace-task-title">Task Title</label>
            <input
              id="workspace-task-title"
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Enter task title"
              maxLength={150}
              required
            />

            <label htmlFor="workspace-task-description">Description</label>
            <textarea
              id="workspace-task-description"
              value={taskDescription}
              onChange={(e) => setTaskDescription(e.target.value)}
              placeholder="Add task details or acceptance criteria"
              rows={2}
            />

            <div className="task-form-row">
              <div className="task-form-field">
                <label htmlFor="workspace-task-assignee">Assign to Member</label>
                <select
                  id="workspace-task-assignee"
                  value={taskAssignee}
                  onChange={(e) => setTaskAssignee(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {workspaceMembers.map((member) => (
                    <option key={member.user_id} value={member.user_id}>
                      {member.full_name
                        ? `${member.full_name} (${member.email})`
                        : member.email}
                    </option>
                  ))}
                </select>
              </div>

              <div className="task-form-field">
                <label htmlFor="workspace-task-due">Due Date</label>
                <input
                  id="workspace-task-due"
                  type="date"
                  value={taskDueDate}
                  onChange={(e) => setTaskDueDate(e.target.value)}
                />
              </div>
            </div>

            <button type="submit" disabled={creatingTask}>
              {creatingTask
                ? "Submitting..."
                : isAdmin
                ? "Create & Assign Task"
                : "Submit for Admin Approval"}
            </button>
          </form>

          {(() => {
            const pendingApprovalTasks = workspaceTasks.filter(
              (task) => task.status === "pending_approval"
            );

            if (pendingApprovalTasks.length === 0) return null;

            return (
              <div className="pending-task-approvals">
                <h3>
                  Pending Task Approvals ({pendingApprovalTasks.length})
                </h3>

                <div className="workspace-task-list">
                  {pendingApprovalTasks.map((task) => {
                    const isUpdating = updatingTaskId === task.id;

                    return (
                      <article className="workspace-task-card" key={task.id}>
                        <div className="workspace-task-top">
                          <div>
                            <h4>{task.title}</h4>
                            {task.description && (
                              <p className="workspace-task-desc">
                                {task.description}
                              </p>
                            )}
                          </div>

                          <span className="task-status-badge status-pending_approval">
                            Pending Approval
                          </span>
                        </div>

                        <div className="workspace-task-meta">
                          <span>
                            <strong>Proposed for:</strong>{" "}
                            {getMemberLabel(task.assigned_to)}
                          </span>
                          {task.due_date && (
                            <span>
                              <strong>Due:</strong> {task.due_date}
                            </span>
                          )}
                          <span>
                            <strong>Requested by:</strong>{" "}
                            {getMemberLabel(task.created_by)}
                          </span>
                        </div>

                        {isAdmin && (
                          <div className="workspace-task-controls">
                            <button
                              type="button"
                              className="task-complete-button"
                              disabled={isUpdating}
                              onClick={() =>
                                handleReviewTask(task.id, "approved")
                              }
                            >
                              Approve Task
                            </button>
                            <button
                              type="button"
                              className="task-delete-button"
                              disabled={isUpdating}
                              onClick={() =>
                                handleReviewTask(task.id, "rejected")
                              }
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {loadingTasks ? (
            <p>Loading tasks...</p>
          ) : (
            (() => {
              const activeTasks = workspaceTasks.filter(
                (task) => task.status !== "pending_approval"
              );
              const visibleTasks =
                taskFilter === "mine"
                  ? activeTasks.filter(
                      (task) => task.assigned_to === user?.id
                    )
                  : activeTasks;

              if (visibleTasks.length === 0) {
                return (
                  <p>
                    {taskFilter === "mine"
                      ? "No tasks are assigned to you in this workspace yet."
                      : "No active tasks in this workspace yet."}
                  </p>
                );
              }

              const statusOptions = getStatusOptions();

              return (
                <div className="workspace-task-list">
                  {visibleTasks.map((task) => {
                    const isRejected = task.status === "rejected";
                    const canUpdate =
                      !isRejected &&
                      (isAdmin || task.assigned_to === user?.id);
                    const isUpdating = updatingTaskId === task.id;
                    const currentStatus = task.status || statusOptions[0].value;
                    const hasCurrentStatus = statusOptions.some(
                      (opt) => opt.value === currentStatus
                    );
                    const completed = isTaskCompleted(currentStatus);

                    return (
                      <article className="workspace-task-card" key={task.id}>
                        <div className="workspace-task-top">
                          <div>
                            <h3>{task.title}</h3>
                            {task.description && (
                              <p className="workspace-task-desc">
                                {task.description}
                              </p>
                            )}
                          </div>

                          <span
                            className={`task-status-badge status-${currentStatus}`}
                          >
                            {formatStatusLabel(currentStatus)}
                          </span>
                        </div>

                        <div className="workspace-task-meta">
                          <span>
                            <strong>Assigned to:</strong>{" "}
                            {getMemberLabel(task.assigned_to)}
                          </span>
                          {task.due_date && (
                            <span>
                              <strong>Due:</strong> {task.due_date}
                            </span>
                          )}
                          <span>
                            <strong>Created by:</strong>{" "}
                            {getMemberLabel(task.created_by)}
                          </span>
                        </div>

                        {task.blocker && (
                          <div className="workspace-task-blocker">
                            <strong>Blocker:</strong> {task.blocker}
                          </div>
                        )}

                        {canUpdate && (
                          <div className="workspace-task-controls">
                            {isAdmin && (
                              <>
                                <label className="task-inline-control">
                                  <span>Status</span>
                                  <select
                                    value={currentStatus}
                                    disabled={isUpdating}
                                    onChange={(e) =>
                                      handleUpdateTaskStatus(
                                        task.id,
                                        e.target.value
                                      )
                                    }
                                  >
                                    {!hasCurrentStatus && (
                                      <option value={currentStatus}>
                                        {formatStatusLabel(currentStatus)}
                                      </option>
                                    )}
                                    {statusOptions.map((option) => (
                                      <option
                                        key={option.value}
                                        value={option.value}
                                      >
                                        {option.label}
                                      </option>
                                    ))}
                                  </select>
                                </label>

                                <label className="task-inline-control">
                                  <span>Assignee</span>
                                  <select
                                    value={task.assigned_to || ""}
                                    disabled={isUpdating}
                                    onChange={(e) =>
                                      updateTaskFields(
                                        task.id,
                                        {
                                          assigned_to: e.target.value || null,
                                        },
                                        "Task assignee updated."
                                      )
                                    }
                                  >
                                    <option value="">Unassigned</option>
                                    {workspaceMembers.map((member) => (
                                      <option
                                        key={member.user_id}
                                        value={member.user_id}
                                      >
                                        {member.full_name
                                          ? `${member.full_name} (${member.email})`
                                          : member.email}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              </>
                            )}

                            <button
                              type="button"
                              className="task-secondary-button"
                              disabled={isUpdating}
                              onClick={() => {
                                if (editingBlockerId === task.id) {
                                  setEditingBlockerId(null);
                                  setBlockerDraft("");
                                } else {
                                  setEditingBlockerId(task.id);
                                  setBlockerDraft(task.blocker || "");
                                }
                              }}
                            >
                              {editingBlockerId === task.id
                                ? "Cancel Blocker"
                                : task.blocker
                                ? "Edit Blocker"
                                : "Add Blocker"}
                            </button>

                            {isAdmin ? (
                              <button
                                type="button"
                                className="task-delete-button"
                                disabled={isUpdating}
                                onClick={() => handleDeleteTask(task.id)}
                              >
                                Delete
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="task-complete-button"
                                disabled={isUpdating || completed}
                                onClick={() =>
                                  handleUpdateTaskStatus(
                                    task.id,
                                    getCompletedStatusValue()
                                  )
                                }
                              >
                                {completed ? "Completed ✓" : "Complete"}
                              </button>
                            )}
                          </div>
                        )}

                        {editingBlockerId === task.id && (
                          <div className="task-blocker-editor">
                            <input
                              type="text"
                              value={blockerDraft}
                              onChange={(e) => setBlockerDraft(e.target.value)}
                              placeholder="Describe blocker (leave empty to clear)"
                            />
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => handleSaveBlocker(task.id)}
                            >
                              Save Blocker
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              );
            })()
          )}
        </section>
      </div>
    );
  }

  // MAIN WORKSPACE VIEW
  return (
    <div className="workspace-page">
      <div className="workspace-header">
        <div>
          <h1>Workspaces</h1>
          <p>Create a team, discover communities and collaborate.</p>
        </div>

        <button className="workspace-back" onClick={onBack}>
          Back to Tasks
        </button>
      </div>

      {message && <div className="workspace-success">{message}</div>}
      {error && <div className="workspace-error">{error}</div>}

      <section className="workspace-section">
        <h2>Create a Workspace</h2>

        <form onSubmit={handleCreateWorkspace}>
          <label>Workspace Name</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Enter workspace name"
            maxLength={80}
            required
          />

          <label>Description</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe your workspace"
            maxLength={500}
            rows={3}
          />

          <label className="workspace-checkbox">
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
            />
            Make this workspace public and discoverable
          </label>

          <button type="submit" disabled={creating}>
            {creating ? "Creating..." : "Create Workspace"}
          </button>
        </form>
      </section>

      <section className="workspace-section">
        <h2>My Workspaces</h2>

        {myWorkspaces.length === 0 ? (
          <p>You haven't joined any workspaces yet.</p>
        ) : (
          <div className="workspace-grid">
            {myWorkspaces.map((workspace) => (
              <article className="workspace-card" key={workspace.id}>
                <h3>{workspace.name}</h3>
                <p>{workspace.description || "No description provided."}</p>

                <span className="workspace-role">
                  Your role: {workspace.role}
                </span>

                <span className="workspace-visibility">
                  {workspace.is_public ? "Public" : "Private"}
                </span>

                <button
                  className="manage-workspace-button"
                  onClick={() => openWorkspace(workspace)}
                >
                  Manage Workspace
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="workspace-section">
        <h2>Discover Workspaces</h2>

        <div className="workspace-grid">
          {publicWorkspaces
            .filter(
              (workspace) =>
                !myWorkspaces.some(
                  (member) => member.id === workspace.id
                )
            )
            .map((workspace) => {
              const requestStatus = getRequestStatus(workspace.id);

              return (
                <article className="workspace-card" key={workspace.id}>
                  <h3>{workspace.name}</h3>
                  <p>{workspace.description || "No description provided."}</p>

                  {requestStatus === "pending" ? (
                    <span className="workspace-pending">
                      Request Pending
                    </span>
                  ) : requestStatus === "rejected" ? (
                    <span className="workspace-rejected">
                      Request Rejected
                    </span>
                  ) : (
                    <button
                      onClick={() => handleJoinRequest(workspace.id)}
                    >
                      Request to Join
                    </button>
                  )}
                </article>
              );
            })}
        </div>

        {publicWorkspaces.length === 0 && (
          <p>No public workspaces are available yet.</p>
        )}
      </section>

      <section className="workspace-section">
        <h2>Membership Requests</h2>

        {adminRequests.length === 0 ? (
          <p>No pending membership requests.</p>
        ) : (
          adminRequests.map((request) => {
            const workspace = myWorkspaces.find(
              (item) => item.id === request.workspace_id
            );

            return (
              <article className="request-card" key={request.id}>
                <div>
                  <strong>{workspace?.name || "Workspace"}</strong>
                  <p>Applicant user ID: {request.user_id}</p>
                </div>

                <div className="request-actions">
                  <button
                    onClick={() =>
                      handleReviewRequest(request.id, "approved")
                    }
                  >
                    Approve
                  </button>

                  <button
                    className="reject-button"
                    onClick={() =>
                      handleReviewRequest(request.id, "rejected")
                    }
                  >
                    Reject
                  </button>
                </div>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}

export default Workspace;
