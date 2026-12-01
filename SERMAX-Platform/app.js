(() => {
  const $ = id => document.getElementById(id);
  const nav = [...document.querySelectorAll(".nav-item")];
  const views = {chat:"chatView",projects:"projectsView",tasks:"tasksView",engines:"enginesView",memory:"memoryView",devices:"devicesView"};
  const names = {chat:"Conversa",projects:"Projetos",tasks:"Tarefas",engines:"Motores",memory:"Memória",devices:"Dispositivos"};
  let conversationId = null;
  let activeProjectId = null;
  let sending = false;
  let pendingFiles = [];

  const toast = message => {
    $("toast").textContent = message;
    $("toast").classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => $("toast").classList.remove("show"), 3000);
  };
  function switchView(name) {
    Object.values(views).forEach(id => $(id).classList.remove("active"));
    $(views[name]).classList.add("active");
    nav.forEach(item => item.classList.toggle("active", item.dataset.view === name));
    $("sectionName").textContent = names[name];
    $("sidebar").classList.remove("open");
    if (name === "projects") refreshProjects();
    if (name === "tasks") refreshTasks();
    if (name === "engines") refreshEngines();
    if (name === "memory") refreshMemory();
    if (name === "devices") refreshDevices();
  }
  async function refreshHealth() {
    try {
      const response = await fetch("/api/health");
      if (!response.ok) throw new Error("API indisponível");
      const data = await response.json();
      document.querySelectorAll(".connection").forEach(el => {
        el.innerHTML = '<span class="state-dot" style="background:#9be34b"></span> Serviço local online';
      });
      const state = document.querySelector(".service-state");
      if (state) state.innerHTML = '<span class="state-dot" style="background:#9be34b"></span><div><b>API local online</b><small>Núcleo: ' + data.core + '</small></div>';
    } catch {
      document.querySelectorAll(".connection").forEach(el => {
        el.innerHTML = '<span class="state-dot"></span> Serviço desconectado';
      });
    }
  }
  nav.forEach(item => item.addEventListener("click", () => switchView(item.dataset.view)));
  $("openSidebar").addEventListener("click", () => $("sidebar").classList.add("open"));
  $("closeSidebar").addEventListener("click", () => $("sidebar").classList.remove("open"));

  function updateProjectContext() {
    const label = $("activeProjectLabel");
    if (!label) return;
    label.textContent = activeProjectName ? "Projeto: " + activeProjectName : "";
    label.hidden = !activeProjectName;
  }
  let activeProjectName = "";
  function resetChat() {
    if (sending) return;
    $("conversation").replaceChildren();
    $("conversation").classList.remove("has-messages");
    $("attachmentList").replaceChildren();
    pendingFiles = [];
    $("messageInput").value = "";
    conversationId = null;
    updateProjectContext();
    switchView("chat");
  }
  $("newChat").addEventListener("click", resetChat);

  function appendMessage(role, text, status="complete") {
    $("welcome").style.display = "none";
    const area = $("conversation");
    area.classList.add("has-messages");
    const item = document.createElement("div");
    item.className = role === "user" ? "message" : (role === "error" ? "system-note error" : "system-note");
    item.textContent = text;
    if (status === "error") item.title = "Mensagem registrada, mas o núcleo não concluiu a solicitação.";
    area.appendChild(item);
    area.scrollTop = area.scrollHeight;
    return item;
  }

  async function refreshRecent() {
    const list = $("recentList");
    try {
      const response = await fetch("/api/conversations");
      if (!response.ok) throw new Error("Histórico indisponível");
      const conversations = await response.json();
      list.replaceChildren();
      if (!conversations.length) {
        const empty = document.createElement("p");
        empty.className = "recent-item";
        empty.textContent = "Nenhuma conversa";
        list.appendChild(empty);
        return;
      }
      conversations.forEach(conversation => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "recent-item" + (conversation.id === conversationId ? " active" : "");
        const dot = document.createElement("span");
        dot.className = "recent-dot";
        const title = document.createElement("span");
        title.textContent = conversation.title || "Conversa";
        title.className = "recent-title";
        button.append(dot, title);
        button.title = conversation.title || "Abrir conversa";
        button.addEventListener("click", () => openConversation(conversation.id));
        list.appendChild(button);
      });
    } catch {
      list.textContent = "Histórico indisponível";
    }
  }

  async function openConversation(id) {
    if (sending) return;
    try {
      const response = await fetch("/api/conversations/" + encodeURIComponent(id));
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Falha ao abrir conversa.");
      conversationId = data.conversation.id;
      activeProjectId = data.conversation.project_id || null;
      activeProjectName = "";
      if (activeProjectId) {
        const projectResponse = await fetch("/api/projects/" + encodeURIComponent(activeProjectId));
        if (projectResponse.ok) activeProjectName = (await projectResponse.json()).name;
        else activeProjectName = "Projeto arquivado";
      }
      $("conversation").replaceChildren();
      $("conversation").classList.remove("has-messages");
      $("welcome").style.display = "none";
      data.messages.forEach(message => appendMessage(message.role, message.content, message.status));
      updateProjectContext();
      switchView("chat");
      await refreshRecent();
      await refreshAttachments();
    } catch (error) {
      toast("Não foi possível abrir a conversa. " + error.message);
    }
  }

  async function consumeChatStream(response, onSnapshot) {
    if (!response.body || typeof response.body.getReader !== "function") {
      throw new Error("O navegador não disponibilizou leitura do streaming.");
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let completed = null;

    function dispatch(frame) {
      if (!frame.trim()) return;
      let eventName = "message";
      const dataLines = [];
      frame.split(/\r?\n/).forEach(line => {
        if (line.startsWith("event:")) eventName = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
      });
      if (!dataLines.length) return;
      let data;
      try { data = JSON.parse(dataLines.join("\n")); }
      catch { throw new Error("O servidor enviou um evento de streaming inválido."); }
      if (eventName === "snapshot") onSnapshot(data.text || "");
      else if (eventName === "complete") {
        completed = data;
        onSnapshot(data.answer || "");
      } else if (eventName === "error") {
        throw new Error(data.detail || "O núcleo não concluiu a resposta.");
      }
    }

    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, {stream:true});
      let boundary;
      while ((boundary = buffer.indexOf("\n\n")) >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        dispatch(frame);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) dispatch(buffer);
    if (!completed) throw new Error("A conexão terminou antes da confirmação da resposta.");
    return completed;
  }

  async function submitMessage(value) {
    const message = value.trim();
    if (!message || sending) return;
    sending = true;
    appendMessage("user", message);
    $("messageInput").value = "";
    $("messageInput").style.height = "auto";
    $("sendButton").disabled = true;
    $("sendButton").textContent = "…";
    try {
      const response = await fetch("/api/chat/stream", {
        method: "POST",
        headers: {"Content-Type":"application/json", "Accept":"text/event-stream"},
        body: JSON.stringify({message, conversation_id:conversationId, project_id:activeProjectId})
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.detail || "Falha na solicitação.");
      }
      const assistantBubble = appendMessage("assistant", "");
      const result = await consumeChatStream(response, text => {
        assistantBubble.textContent = text;
        $("conversation").scrollTop = $("conversation").scrollHeight;
      });
      conversationId = result.conversation_id;
      await uploadPendingFiles();
    } catch (error) {
      appendMessage("error", "Não foi possível obter resposta do MAX. " + error.message, "error");
    } finally {
      sending = false;
      $("sendButton").disabled = false;
      $("sendButton").textContent = "↑";
      await refreshRecent();
      if (conversationId) await refreshAttachments();
    }
  }
  $("sendButton").addEventListener("click", () => submitMessage($("messageInput").value));
  $("messageInput").addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submitMessage(event.currentTarget.value);
    }
  });
  $("messageInput").addEventListener("input", event => {
    event.currentTarget.style.height = "auto";
    event.currentTarget.style.height = Math.min(event.currentTarget.scrollHeight,180) + "px";
  });
  document.querySelectorAll(".quick-card").forEach(button => button.addEventListener("click", () => {
    switchView("chat");
    submitMessage(button.dataset.prompt);
  }));

  function renderPendingFiles() {
    const list = $("attachmentList");
    list.querySelectorAll(".attachment-chip").forEach(item => item.remove());
    pendingFiles.forEach((file, index) => {
      const item = document.createElement("div");
      item.className = "attachment-chip";
      const label = document.createElement("span");
      label.textContent = file.name + " (" + Math.ceil(file.size / 1024) + " KB)";
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remover";
      remove.addEventListener("click", () => {
        pendingFiles.splice(index, 1);
        renderPendingFiles();
      });
      item.append(label, remove);
      list.appendChild(item);
    });
  }

  async function refreshAttachments() {
    const list = $("attachmentList");
    if (!conversationId) return;
    try {
      const response = await fetch("/api/conversations/" + encodeURIComponent(conversationId) + "/attachments");
      const items = await response.json();
      if (!response.ok) throw new Error(items.detail || "Falha ao listar anexos.");
      list.replaceChildren();
      items.forEach(item => {
        const row = document.createElement("div");
        row.className = "attachment-row";
        const name = document.createElement("span");
        name.textContent = item.name + " (" + Math.ceil(item.size_bytes / 1024) + " KB)";
        const extraction = document.createElement("small");
        const extractionLabels = {
          completed: item.extraction_method === "ocr" || item.extraction_method === "mixed" ? "OCR concluído" : "Texto extraído",
          partial: "OCR parcial",
          engine_unavailable: "OCR indisponível, instale o Tesseract",
          dependency_unavailable: "Dependência OCR ausente",
          renderer_unavailable: "Renderizador PDF ausente",
          language_unavailable: "Instale os idiomas por e eng",
          timeout: "OCR excedeu o tempo limite",
          no_text: "Nenhum texto reconhecido",
          not_processed: "OCR não executado",
          render_failed: "Falha ao renderizar PDF",
          failed: "Falha na extração"
        };
        extraction.textContent = extractionLabels[item.extraction_status] || "Extração: " + (item.extraction_status || "indisponível");
        const download = document.createElement("a");
        download.href = "/api/conversations/" + encodeURIComponent(conversationId) + "/attachments/" + encodeURIComponent(item.id);
        download.textContent = "Baixar";
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "Excluir";
        remove.addEventListener("click", async () => {
          if (!window.confirm("Excluir o anexo " + item.name + "?")) return;
          const result = await fetch(download.href, {method:"DELETE"});
          if (!result.ok) return toast("Não foi possível excluir o anexo.");
          await refreshAttachments();
        });
        row.append(name, extraction, download, remove);
        list.appendChild(row);
      });
      renderPendingFiles();
    } catch (error) {
      toast(error.message);
    }
  }

  async function uploadPendingFiles() {
    if (!conversationId || !pendingFiles.length) return;
    const remaining = [];
    for (const file of pendingFiles) {
      const form = new FormData();
      form.append("file", file, file.name);
      try {
        const response = await fetch("/api/conversations/" + encodeURIComponent(conversationId) + "/attachments", {
          method:"POST", body:form
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || "Falha ao enviar " + file.name);
        toast("Anexo salvo: " + data.name + (data.extraction_method === "ocr" || data.extraction_method === "mixed" ? " (OCR concluído)" : data.extraction_status === "engine_unavailable" ? " (OCR indisponível)" : ""));
      } catch (error) {
        remaining.push(file);
        toast(error.message);
      }
    }
    pendingFiles = remaining;
    await refreshAttachments();
  }

  $("attachButton").addEventListener("click", () => $("attachmentInput").click());
  $("attachmentInput").addEventListener("change", event => {
    const selected = [...event.currentTarget.files];
    const allowed = /\.(pdf|docx|txt|jpe?g|png)$/i;
    selected.forEach(file => {
      if (!allowed.test(file.name)) toast("Formato não permitido: " + file.name);
      else if (file.size > 10 * 1024 * 1024) toast("Arquivo acima de 10 MiB: " + file.name);
      else if (pendingFiles.length < 5) pendingFiles.push(file);
      else toast("Limite de 5 anexos por conversa.");
    });
    event.currentTarget.value = "";
    renderPendingFiles();
    if (conversationId) uploadPendingFiles();
  });

  $("modelSelect").addEventListener("change", () => toast("O roteamento do núcleo atual permanece automático."));

  async function showProjectDetails(project) {
    const detail = $("projectDetail");
    const grid = $("projectList");
    detail.hidden = false;
    grid.hidden = true;
    detail.replaceChildren();
    const header = document.createElement("div");
    header.className = "project-detail-header";
    const back = document.createElement("button");
    back.className = "secondary-button";
    back.textContent = "← Voltar aos projetos";
    back.addEventListener("click", () => { detail.hidden = true; grid.hidden = false; });
    const heading = document.createElement("div");
    heading.className = "project-detail-heading";
    const title = document.createElement("h2");
    title.textContent = project.name;
    const description = document.createElement("p");
    description.textContent = project.description || "Sem descrição cadastrada.";
    const instructions = document.createElement("div");
    instructions.className = "project-instructions";
    const instructionsTitle = document.createElement("b");
    instructionsTitle.textContent = "Instruções do projeto";
    const instructionsText = document.createElement("p");
    instructionsText.textContent = project.instructions || "Nenhuma instrução específica cadastrada.";
    instructions.append(instructionsTitle, instructionsText);
    heading.append(title, description, instructions);
    header.append(back, heading);
    const actions = document.createElement("div");
    actions.className = "project-detail-actions";
    const activate = document.createElement("button");
    activate.className = "primary-button";
    activate.textContent = "Nova conversa neste projeto";
    activate.addEventListener("click", () => {
      activeProjectId = project.id;
      activeProjectName = project.name;
      conversationId = null;
      $("attachmentList").replaceChildren();
      pendingFiles = [];
      $("conversation").replaceChildren();
      $("conversation").classList.remove("has-messages");
      $("welcome").style.display = "";
      updateProjectContext();
      switchView("chat");
      toast("Projeto ativo. A próxima conversa será vinculada a ele.");
    });
    const edit = document.createElement("button");
    edit.className = "secondary-button";
    edit.textContent = "Editar projeto";
    edit.addEventListener("click", async () => {
      const updated = await editProject(project);
      if (!updated) return;
      try {
        await showProjectDetails({...project, ...(await fetchProject(project.id))});
      } catch (error) {
        toast(error.message);
      }
    });
    actions.append(activate, edit);
    const conversationSection = document.createElement("div");
    conversationSection.className = "project-conversation-section";
    const listTitle = document.createElement("h3");
    listTitle.textContent = "Conversas vinculadas";
    const list = document.createElement("div");
    list.className = "project-conversation-list";
    list.textContent = "Carregando conversas...";
    conversationSection.append(listTitle, list);
    detail.append(header, actions, conversationSection);
    try {
      const response = await fetch("/api/projects/" + encodeURIComponent(project.id) + "/conversations");
      const conversations = await response.json();
      if (!response.ok) throw new Error(conversations.detail || "Falha ao consultar conversas.");
      list.replaceChildren();
      if (!conversations.length) {
        const empty = document.createElement("p");
        empty.className = "project-empty";
        empty.textContent = "Este projeto ainda não possui conversas.";
        list.appendChild(empty);
      } else {
        conversations.forEach(conversation => {
          const item = document.createElement("button");
          item.type = "button";
          item.className = "project-conversation-item";
          const name = document.createElement("b");
          name.textContent = conversation.title || "Conversa";
          const date = document.createElement("small");
          date.textContent = new Date(conversation.updated_at).toLocaleString("pt-BR");
          item.append(name, date);
          item.addEventListener("click", () => openConversation(conversation.id));
          list.appendChild(item);
        });
      }
    } catch (error) {
      list.textContent = error.message;
    }
  }

  async function fetchProject(id) {
    const response = await fetch("/api/projects/" + encodeURIComponent(id));
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Falha ao consultar projeto.");
    return data;
  }

  async function refreshProjects() {
    const list = $("projectList");
    if (!list) return;
    try {
      const response = await fetch("/api/projects");
      if (!response.ok) throw new Error("Falha ao consultar projetos.");
      const projects = await response.json();
      list.replaceChildren();
      $("projectDetail").hidden = true;
      list.hidden = false;
      if (!projects.length) {
        const empty = document.createElement("div");
        empty.className = "empty-panel";
        empty.innerHTML = '<div class="empty-icon">▦</div><h2>Nenhum projeto cadastrado</h2><p>Crie um projeto para separar conversas e instruções.</p>';
        list.appendChild(empty);
        return;
      }
      projects.forEach(project => {
        const card = document.createElement("article");
        card.className = "project-card";
        const title = document.createElement("h2");
        title.textContent = project.name;
        const description = document.createElement("p");
        description.textContent = project.description || "Sem descrição";
        const meta = document.createElement("small");
        meta.textContent = project.instructions ? "Instruções configuradas" : "Sem instruções específicas";
        const actions = document.createElement("div");
        actions.className = "project-actions";
        const open = document.createElement("button");
        open.className = "primary-button";
        open.textContent = "Abrir projeto";
        open.addEventListener("click", () => showProjectDetails(project));
        const activate = document.createElement("button");
        activate.className = "secondary-button";
        activate.textContent = "Usar no MAX";
        activate.addEventListener("click", () => {
          activeProjectId = project.id;
          activeProjectName = project.name;
          conversationId = null;
          $("conversation").replaceChildren();
          $("conversation").classList.remove("has-messages");
          $("welcome").style.display = "";
          updateProjectContext();
          switchView("chat");
          toast("Projeto ativo. Novas conversas serão associadas a ele.");
        });
        const edit = document.createElement("button");
        edit.className = "secondary-button";
        edit.textContent = "Editar";
        edit.addEventListener("click", () => editProject(project));
        const archive = document.createElement("button");
        archive.className = "secondary-button";
        archive.textContent = "Arquivar";
        archive.addEventListener("click", () => archiveProject(project));
        actions.append(open, activate, edit, archive);
        card.append(title, description, meta, actions);
        list.appendChild(card);
      });
    } catch (error) {
      toast(error.message);
    }
  }

  async function createProject() {
    const name = window.prompt("Nome do projeto:");
    if (name === null) return;
    if (!name.trim()) return toast("Informe um nome para o projeto.");
    const description = window.prompt("Descrição do projeto (opcional):") || "";
    const instructions = window.prompt("Instruções específicas do projeto (opcional):") || "";
    try {
      const response = await fetch("/api/projects", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({name, description, instructions})
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Falha ao criar projeto.");
      toast("Projeto salvo.");
      await refreshProjects();
    } catch (error) { toast(error.message); }
  }
  async function editProject(project) {
    const name = window.prompt("Nome do projeto:", project.name);
    if (name === null) return false;
    if (!name.trim()) { toast("Informe um nome para o projeto."); return false; }
    const description = window.prompt("Descrição:", project.description || "");
    if (description === null) return false;
    const instructions = window.prompt("Instruções:", project.instructions || "");
    if (instructions === null) return false;
    try {
      const response = await fetch("/api/projects/" + encodeURIComponent(project.id), {
        method:"PUT", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({name, description, instructions})
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Falha ao atualizar projeto.");
      if (activeProjectId === project.id) { activeProjectName = data.name; updateProjectContext(); }
      toast("Projeto atualizado.");
      await refreshProjects();
      return true;
    } catch (error) { toast(error.message); return false; }
  }
  async function archiveProject(project) {
    if (!window.confirm('Arquivar "' + project.name + '"? As conversas serão preservadas.')) return;
    try {
      const response = await fetch("/api/projects/" + encodeURIComponent(project.id) + "/archive", {method:"POST"});
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Falha ao arquivar projeto.");
      if (activeProjectId === project.id) { activeProjectId = null; activeProjectName = ""; conversationId = null; updateProjectContext(); }
      toast("Projeto arquivado. Conversas preservadas.");
      await refreshProjects();
    } catch (error) { toast(error.message); }
  }
  $("newProject").addEventListener("click", createProject);
  const taskStatusLabels = {
    pending: "Pendente",
    in_progress: "Em andamento",
    completed: "Concluída",
    cancelled: "Cancelada"
  };
  const taskPriorityLabels = {
    low: "Baixa",
    normal: "Normal",
    high: "Alta",
    urgent: "Urgente"
  };

  async function refreshTasks() {
    const list = $("taskList");
    if (!list) return;
    list.textContent = "Carregando tarefas...";
    try {
      const filter = $("taskStatusFilter").value;
      const url = filter ? "/api/tasks?status=" + encodeURIComponent(filter) : "/api/tasks";
      const response = await fetch(url);
      const tasks = await response.json();
      if (!response.ok) throw new Error(tasks.detail || "Falha ao consultar tarefas.");
      list.replaceChildren();
      if (!tasks.length) {
        const empty = document.createElement("p");
        empty.className = "task-empty";
        empty.textContent = "Nenhuma tarefa neste filtro.";
        list.appendChild(empty);
        return;
      }
      tasks.forEach(task => {
        const card = document.createElement("article");
        card.className = "task-card";
        const main = document.createElement("div");
        main.className = "task-main";
        const title = document.createElement("h2");
        title.textContent = task.title;
        const description = document.createElement("p");
        description.textContent = task.description || "Sem descrição.";
        const meta = document.createElement("div");
        meta.className = "task-meta";
        const priority = document.createElement("span");
        priority.className = "task-priority priority-" + task.priority;
        priority.textContent = "Prioridade: " + taskPriorityLabels[task.priority];
        const due = document.createElement("span");
        if (task.due_at) {
          const parsed = new Date(task.due_at);
          due.textContent = "Prazo: " + (Number.isNaN(parsed.getTime()) ? task.due_at : parsed.toLocaleString("pt-BR"));
        } else {
          due.textContent = "Sem prazo";
        }
        meta.append(priority, due);
        main.append(title, description, meta);
        const controls = document.createElement("div");
        controls.className = "task-controls";
        const status = document.createElement("select");
        status.className = "task-status";
        status.setAttribute("aria-label", "Estado da tarefa " + task.title);
        Object.entries(taskStatusLabels).forEach(([value, label]) => {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = label;
          status.appendChild(option);
        });
        status.value = task.status;
        status.addEventListener("change", () => updateTaskStatus(task.id, status.value));
        controls.appendChild(status);
        card.append(main, controls);
        list.appendChild(card);
      });
    } catch (error) {
      list.textContent = error.message;
      toast(error.message);
    }
  }

  async function updateTaskStatus(taskId, status) {
    try {
      const response = await fetch("/api/tasks/" + encodeURIComponent(taskId) + "/status", {
        method: "PATCH",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({status})
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Falha ao atualizar tarefa.");
      toast("Estado da tarefa atualizado.");
      await refreshTasks();
    } catch (error) {
      toast(error.message);
      await refreshTasks();
    }
  }

  $("taskForm").addEventListener("submit", async event => {
    event.preventDefault();
    const title = $("taskTitle").value.trim();
    if (!title) return toast("Informe o título da tarefa.");
    const dueValue = $("taskDueAt").value;
    const payload = {
      title,
      description: $("taskDescription").value.trim(),
      priority: $("taskPriority").value,
      due_at: dueValue ? new Date(dueValue).toISOString() : null
    };
    try {
      const response = await fetch("/api/tasks", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Falha ao salvar tarefa.");
      $("taskForm").reset();
      $("taskStatusFilter").value = "";
      toast("Tarefa registrada.");
      await refreshTasks();
    } catch (error) {
      toast(error.message);
    }
  });
  $("taskStatusFilter").addEventListener("change", refreshTasks);

  function addEngineCard(container, title, state, detail) {
    const card = document.createElement("article");
    card.className = "engine-card";
    const heading = document.createElement("div");
    heading.className = "engine-card-heading";
    const name = document.createElement("h2");
    name.textContent = title;
    const badge = document.createElement("span");
    badge.className = "engine-state " + (state === "ok" ? "engine-ok" : state === "warn" ? "engine-warn" : "engine-offline");
    badge.textContent = state === "ok" ? "Respondendo" : state === "warn" ? "Não confirmado" : "Indisponível";
    const description = document.createElement("p");
    description.textContent = detail;
    heading.append(name, badge);
    card.append(heading, description);
    container.appendChild(card);
  }

  async function refreshEngines() {
    const panel = $("engineStatus");
    if (!panel) return;
    panel.textContent = "Consultando serviços locais...";
    try {
      const response = await fetch("/api/engines/status", {method:"GET", cache:"no-store"});
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Falha ao verificar os motores.");
      panel.replaceChildren();

      addEngineCard(
        panel,
        "Núcleo SERMAX",
        data.core_loaded ? "ok" : "warn",
        data.core_loaded
          ? "Núcleo carregado nesta sessão da API."
          : "Ainda não carregado. A primeira conversa inicia o núcleo."
      );

      const ollamaDetail = data.ollama.models.length
        ? "API local respondeu. Modelos encontrados: " + data.ollama.models.join(", ")
        : data.ollama.detail + (data.ollama.reachable ? " Nenhum modelo foi listado." : "");
      addEngineCard(panel, "Ollama local", data.ollama.reachable ? "ok" : "offline", ollamaDetail);

      const ocrStatus = data.ocr || {status:"engine_unavailable", languages:[], detail:"Diagnóstico OCR indisponível."};
      const ocrDetail = ocrStatus.detail + (ocrStatus.languages.length ? " Idiomas: " + ocrStatus.languages.join(", ") + "." : "");
      const ocrState = ocrStatus.status === "ready" ? "ok" : ocrStatus.status === "language_unavailable" ? "warn" : "offline";
      addEngineCard(panel, "OCR local", ocrState, ocrDetail);

      addEngineCard(
        panel,
        "OpenJarvis",
        data.openjarvis.environment_files_present ? "warn" : "offline",
        data.openjarvis.detail
      );

      const route = data.last_route.backend === "nao_executado"
        ? "Nenhuma rota foi registrada nesta sessão."
        : "Último backend registrado: " + data.last_route.backend
          + (data.last_route.fallback ? ". Fallback: " + data.last_route.fallback : "");
      addEngineCard(panel, "Último roteamento", data.last_route.backend === "nao_executado" ? "warn" : "ok", route);

      const note = document.createElement("p");
      note.className = "engine-diagnostic-footnote";
      note.textContent = "Verificação somente leitura. Nenhuma inferência foi iniciada.";
      panel.appendChild(note);
    } catch (error) {
      panel.textContent = error.message;
      toast(error.message);
    }
  }

  $("refreshEngines").addEventListener("click", refreshEngines);

  async function refreshMemory() {
    const list = $("memoryList");
    const count = $("memoryCount");
    if (!list || !count) return;
    list.textContent = "Consultando memória carregada pelo núcleo...";
    count.textContent = "Consultando...";
    try {
      const query = $("memorySearch").value.trim();
      const params = new URLSearchParams({limit: "100"});
      if (query) params.set("q", query);
      const response = await fetch("/api/memory?" + params.toString(), {
        method: "GET",
        cache: "no-store"
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Falha ao consultar a memória.");
      list.replaceChildren();
      if (data.status === "core_not_loaded") {
        count.textContent = "Núcleo ainda não carregado";
        const empty = document.createElement("p");
        empty.className = "memory-empty";
        empty.textContent = data.message;
        list.appendChild(empty);
        return;
      }
      count.textContent = data.returned + " de " + data.total + " registros encontrados";
      if (!data.items.length) {
        const empty = document.createElement("p");
        empty.className = "memory-empty";
        empty.textContent = query ? "Nenhuma memória corresponde à busca." : "Não há registros pessoais disponíveis.";
        list.appendChild(empty);
        return;
      }
      data.items.forEach((memory, index) => {
        const card = document.createElement("article");
        card.className = "memory-card";
        const number = document.createElement("span");
        number.className = "memory-index";
        number.textContent = String(Number.isInteger(memory.id) ? memory.id + 1 : index + 1).padStart(2, "0");
        const text = document.createElement("p");
        text.textContent = memory.content;
        card.append(number, text);
        list.appendChild(card);
      });
    } catch (error) {
      count.textContent = "Consulta indisponível";
      list.textContent = error.message;
      toast(error.message);
    }
  }

  $("refreshMemory").addEventListener("click", refreshMemory);

  async function refreshDevices() {
    const list = $("devicePendingList");
    const count = $("devicePendingCount");
    const activeList = $("deviceActiveList");
    const activeCount = $("deviceActiveCount");
    if (!list || !count || !activeList || !activeCount) return;
    list.textContent = "Consultando pedidos locais...";
    activeList.textContent = "Consultando dispositivos ativos...";
    count.textContent = "Consultando...";
    activeCount.textContent = "Consultando...";
    try {
      const [pendingResponse, activeResponse] = await Promise.all([
        fetch("/api/local/pairings/pending", {method:"GET", cache:"no-store"}),
        fetch("/api/local/devices", {method:"GET", cache:"no-store"})
      ]);
      const [data, activeData] = await Promise.all([pendingResponse.json(), activeResponse.json()]);
      if (!pendingResponse.ok) throw new Error(data.detail || "Falha ao consultar pareamentos.");
      if (!activeResponse.ok) throw new Error(activeData.detail || "Falha ao consultar dispositivos ativos.");
      activeList.replaceChildren();
      const activeItems = Array.isArray(activeData.items) ? activeData.items : [];
      activeCount.textContent = activeItems.length + (activeItems.length === 1 ? " dispositivo" : " dispositivos");
      if (!activeItems.length) {
        const emptyActive = document.createElement("p");
        emptyActive.className = "device-empty";
        emptyActive.textContent = "Nenhum dispositivo autorizado ativo.";
        activeList.appendChild(emptyActive);
      }
      activeItems.forEach(item => {
        const card = document.createElement("article");
        card.className = "device-pending-card";
        const details = document.createElement("div");
        const device = document.createElement("h3");
        device.textContent = item.device_id;
        const expiry = document.createElement("p");
        const expiryDate = new Date(Number(item.expires_at) * 1000);
        expiry.textContent = "Credencial expira em: " + (Number.isNaN(expiryDate.getTime()) ? "horário indisponível" : expiryDate.toLocaleString("pt-BR"));
        const created = document.createElement("small");
        const createdDate = new Date(Number(item.created_at) * 1000);
        created.textContent = "Autorizado em: " + (Number.isNaN(createdDate.getTime()) ? "horário indisponível" : createdDate.toLocaleString("pt-BR"));
        details.append(device, expiry, created);
        const revoke = document.createElement("button");
        revoke.type = "button";
        revoke.className = "secondary-button";
        revoke.textContent = "Revogar acesso";
        revoke.addEventListener("click", async () => {
          if (!window.confirm("Revogar o acesso do dispositivo " + item.device_id + "? A ação encerra a credencial atual.")) return;
          revoke.disabled = true;
          try {
            const result = await fetch("/api/local/devices/" + encodeURIComponent(item.device_id) + "/revoke", {method:"POST"});
            const payload = await result.json();
            if (!result.ok) throw new Error(payload.detail || "Falha ao revogar dispositivo.");
            toast("Acesso revogado para " + item.device_id + ".");
            await refreshDevices();
          } catch (error) {
            toast(error.message);
            revoke.disabled = false;
          }
        });
        card.append(details, revoke);
        activeList.appendChild(card);
      });
      list.replaceChildren();
      const items = Array.isArray(data.items) ? data.items : [];
      count.textContent = items.length + (items.length === 1 ? " pedido" : " pedidos");
      if (!items.length) {
        const empty = document.createElement("p");
        empty.className = "device-empty";
        empty.textContent = "Nenhum pedido aguardando aprovação.";
        list.appendChild(empty);
        return;
      }
      items.forEach(item => {
        const card = document.createElement("article");
        card.className = "device-pending-card";
        const details = document.createElement("div");
        const device = document.createElement("h3");
        device.textContent = item.device || "Dispositivo sem identificação";
        const expiry = document.createElement("p");
        const date = new Date(Number(item.expires_at) * 1000);
        expiry.textContent = "Expira em: " + (Number.isNaN(date.getTime()) ? "horário indisponível" : date.toLocaleString("pt-BR"));
        const id = document.createElement("small");
        id.textContent = "Pedido: " + String(item.reservation_id || "").slice(0, 12) + "…";
        details.append(device, expiry, id);
        const approve = document.createElement("button");
        approve.type = "button";
        approve.className = "primary-button";
        approve.textContent = "Aprovar neste PC";
        approve.addEventListener("click", async () => {
          if (!window.confirm("Autorizar o dispositivo " + item.device + " neste computador?")) return;
          approve.disabled = true;
          try {
            const result = await fetch("/api/local/pairings/" + encodeURIComponent(item.reservation_id) + "/approve", {
              method:"POST", headers:{"Content-Type":"application/json"},
              body:JSON.stringify({device_id:item.device})
            });
            const payload = await result.json();
            if (!result.ok) throw new Error(payload.detail || "A aprovação falhou.");
            toast("Dispositivo aprovado. A emissão da credencial ocorrerá na etapa de pareamento do cliente.");
            await refreshDevices();
          } catch (error) {
            toast(error.message);
            approve.disabled = false;
          }
        });
        card.append(details, approve);
        list.appendChild(card);
      });
    } catch (error) {
      count.textContent = "Consulta indisponível";
      list.textContent = error.message;
      toast(error.message);
    }
  }

  $("deviceInviteForm").addEventListener("submit", async event => {
    event.preventDefault();
    const deviceId = $("deviceInviteId").value.trim();
    if (!deviceId) return toast("Informe o identificador do dispositivo.");
    const result = $("deviceInviteResult");
    result.hidden = false;
    result.textContent = "Gerando convite local...";
    try {
      const response = await fetch("/api/local/pairings", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({device_id:deviceId})
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Falha ao gerar convite.");
      result.replaceChildren();
      const label = document.createElement("p");
      label.textContent = "Código temporário para " + data.device_id + ". Validade: " + data.expires_in + " segundos.";
      const code = document.createElement("code");
      code.className = "device-pairing-code";
      code.textContent = data.code;
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "secondary-button";
      copy.textContent = "Copiar código";
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(data.code);
          toast("Código copiado.");
        } catch {
          toast("Cópia indisponível. Selecione o código manualmente.");
        }
      });
      result.append(label, code, copy);
      $("deviceInviteId").value = "";
      toast("Convite gerado. O código é temporário e de uso único.");
    } catch (error) {
      result.textContent = error.message;
      toast(error.message);
    }
  });
  $("refreshDevices").addEventListener("click", refreshDevices);

  $("memorySearch").addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      refreshMemory();
    }
  });

  let appStarted = false;
  function startApp() {
    if (appStarted) return;
    appStarted = true;
    refreshHealth();
    refreshRecent();
    setInterval(refreshHealth, 15000);
  }

  const isRemoteClient = !["127.0.0.1", "localhost", "::1"].includes(window.location.hostname);
  const pairingStorageKey = "sermax.pendingPairing.v1";

  function setRemotePairingStatus(message) {
    $("remoteAuthStatus").textContent = message;
  }

  function restorePendingPairing() {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(pairingStorageKey) || "null");
      if (!saved || typeof saved.deviceId !== "string" || typeof saved.reservationId !== "string") return;
      $("remoteDeviceId").value = saved.deviceId;
      $("remotePairingForm").hidden = true;
      $("remoteFinalizeButton").disabled = false;
      $("remoteCancelPairing").hidden = false;
      setRemotePairingStatus("Pedido enviado. Aprove este dispositivo no computador central. Depois, clique em Verificar aprovação e conectar.");
    } catch {
      window.sessionStorage.removeItem(pairingStorageKey);
    }
  }

  async function checkRemoteSession() {
    try {
      const response = await fetch("/api/device/session", {
        method: "GET", cache: "no-store", credentials: "same-origin"
      });
      if (!response.ok) return false;
      const session = await response.json();
      if (session.authenticated !== true || !session.device_id) return false;
      window.sessionStorage.removeItem(pairingStorageKey);
      $("remoteAuthGate").hidden = true;
      $("remoteLogoutButton").hidden = false;
      document.body.classList.remove("remote-locked");
      startApp();
      return true;
    } catch {
      return false;
    }
  }

  async function initializeRemoteClient() {
    document.body.classList.add("remote-locked");
    $("remoteAuthGate").hidden = false;
    $("remoteLogoutButton").hidden = true;
    if (await checkRemoteSession()) return;
    restorePendingPairing();
    if (!$("remoteAuthStatus").textContent || $("remoteAuthStatus").textContent.includes("Verificando")) {
      setRemotePairingStatus("Este navegador ainda não está autorizado. Use o código temporário emitido no computador central.");
    }
  }

  $("remotePairingForm").addEventListener("submit", async event => {
    event.preventDefault();
    const deviceId = $("remoteDeviceId").value.trim();
    const code = $("remotePairingCode").value.trim();
    if (!deviceId || !code) return setRemotePairingStatus("Informe o identificador e o código temporário.");
    const button = $("remoteReserveButton");
    button.disabled = true;
    setRemotePairingStatus("Enviando pedido ao computador central...");
    try {
      const response = await fetch("/api/device/pairing/reserve", {
        method: "POST",
        credentials: "same-origin",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({device_id: deviceId, code})
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Não foi possível reservar o código.");
      window.sessionStorage.setItem(pairingStorageKey, JSON.stringify({
        deviceId, reservationId: data.reservation_id
      }));
      $("remotePairingForm").hidden = true;
      $("remoteFinalizeButton").disabled = false;
      $("remoteCancelPairing").hidden = false;
      $("remotePairingCode").value = "";
      setRemotePairingStatus("Pedido enviado. Aprove este dispositivo no computador central. Depois, clique em Verificar aprovação e conectar.");
    } catch (error) {
      setRemotePairingStatus(error.message);
      button.disabled = false;
    }
  });

  $("remoteFinalizeButton").addEventListener("click", async () => {
    let saved;
    try {
      saved = JSON.parse(window.sessionStorage.getItem(pairingStorageKey) || "null");
    } catch {
      saved = null;
    }
    if (!saved) {
      setRemotePairingStatus("Nenhum pedido pendente neste navegador. Inicie o pareamento novamente.");
      $("remotePairingForm").hidden = false;
      $("remoteFinalizeButton").disabled = true;
      return;
    }
    const button = $("remoteFinalizeButton");
    button.disabled = true;
    setRemotePairingStatus("Consultando a aprovação local...");
    try {
      const response = await fetch("/api/device/pairing/finalize", {
        method: "POST",
        credentials: "same-origin",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          device_id: saved.deviceId,
          reservation_id: saved.reservationId
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "A aprovação ainda não foi concluída.");
      setRemotePairingStatus("Dispositivo autorizado. Confirmando sessão protegida...");
      if (!(await checkRemoteSession())) {
        throw new Error("O servidor não confirmou a sessão protegida. Tente novamente.");
      }
    } catch (error) {
      setRemotePairingStatus(error.message + " Após aprovar no PC, tente novamente.");
      button.disabled = false;
    }
  });

  $("remoteCancelPairing").addEventListener("click", () => {
    window.sessionStorage.removeItem(pairingStorageKey);
    $("remotePairingForm").hidden = false;
    $("remotePairingCode").value = "";
    $("remoteReserveButton").disabled = false;
    $("remoteFinalizeButton").disabled = true;
    $("remoteCancelPairing").hidden = true;
    setRemotePairingStatus("Pedido local removido deste navegador. O código temporário anterior continua sujeito à expiração.");
  });

  $("remoteLogoutButton").addEventListener("click", async () => {
    const button = $("remoteLogoutButton");
    button.disabled = true;
    try {
      const response = await fetch("/api/device/logout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store"
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Não foi possível encerrar a sessão.");
      window.sessionStorage.removeItem(pairingStorageKey);
      button.hidden = true;
      button.disabled = false;
      $("remoteAuthGate").hidden = false;
      $("remotePairingForm").hidden = false;
      $("remotePairingCode").value = "";
      $("remoteReserveButton").disabled = false;
      $("remoteFinalizeButton").disabled = true;
      $("remoteCancelPairing").hidden = true;
      setRemotePairingStatus("Sessão encerrada neste navegador. Para conectar novamente, faça um novo pareamento.");
      document.body.classList.add("remote-locked");
    } catch (error) {
      setRemotePairingStatus(error.message);
      button.disabled = false;
    }
  });

  if (isRemoteClient) {
    initializeRemoteClient();
  } else {
    $("remoteAuthGate").hidden = true;
    startApp();
  }
})();