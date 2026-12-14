(() => {
    "use strict";

    const STORAGE_KEY = "pdf_chatbot_sessions_v1";
    const MOBILE_BREAKPOINT = 768;

    // DOM Elements
    const appShell = document.getElementById("appShell");
    const sidebarBackdrop = document.getElementById("sidebarBackdrop");
    const menuToggleBtn = document.getElementById("menuToggleBtn");
    const sidebarCloseBtn = document.getElementById("sidebarCloseBtn");
    const newChatBtn = document.getElementById("newChatBtn");
    const clearHistoryBtn = document.getElementById("clearHistoryBtn");
    const historyList = document.getElementById("historyList");
    const historyEmpty = document.getElementById("historyEmpty");

    const chatTitle = document.getElementById("chatTitle");
    const statusPill = document.getElementById("statusPill");
    const statusText = document.getElementById("statusText");
    const chatViewport = document.getElementById("chatViewport");
    const welcomeScreen = document.getElementById("welcomeScreen");
    const suggestionGrid = document.getElementById("suggestionGrid");
    const messagesContainer = document.getElementById("messagesContainer");

    const chatForm = document.getElementById("chatForm");
    const messageInput = document.getElementById("messageInput");
    const sendBtn = document.getElementById("sendBtn");
    const sessionIndicator = document.getElementById("sessionIndicator");

    // Application State
    let sessions = loadSessions();
    let activeSession = createDraftSession();
    let isSending = false;

    // ----------------------------------------------------------------------
    // Utilities
    // ----------------------------------------------------------------------

    function generateSessionId() {
        if (window.crypto && typeof window.crypto.randomUUID === "function") {
            return window.crypto.randomUUID();
        }
        return (
            "sess-" +
            Date.now().toString(36) +
            "-" +
            Math.random().toString(36).slice(2, 10)
        );
    }

    function createDraftSession() {
        return {
            id: generateSessionId(),
            title: "New Chat",
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: []
        };
    }

    function loadSessions() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            return parsed.filter(
                (item) =>
                    item &&
                    typeof item.id === "string" &&
                    Array.isArray(item.messages)
            );
        } catch (_err) {
            return [];
        }
    }

    function saveSessions() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
        } catch (_err) {
            // Ignore storage quota or private mode errors gracefully
        }
    }

    function formatShortTime(timestamp) {
        try {
            return new Date(timestamp).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit"
            });
        } catch (_err) {
            return "";
        }
    }

    function formatSessionDate(timestamp) {
        try {
            const date = new Date(timestamp);
            const now = new Date();
            const isToday = date.toDateString() === now.toDateString();
            if (isToday) {
                return formatShortTime(timestamp);
            }
            return date.toLocaleDateString([], {
                month: "short",
                day: "numeric"
            });
        } catch (_err) {
            return "";
        }
    }

    function buildTitleFromMessage(text) {
        const cleaned = text.replace(/\s+/g, " ").trim();
        if (cleaned.length <= 42) return cleaned;
        return cleaned.slice(0, 40).trimEnd() + "...";
    }

    function isMobileViewport() {
        return window.innerWidth <= MOBILE_BREAKPOINT;
    }

    // ----------------------------------------------------------------------
    // Safe Rich Text Renderer (No innerHTML on user/model content)
    // ----------------------------------------------------------------------

    function appendInlineNodes(parent, text) {
        const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
        let lastIndex = 0;
        let match;

        while ((match = tokenRegex.exec(text)) !== null) {
            if (match.index > lastIndex) {
                parent.appendChild(
                    document.createTextNode(text.slice(lastIndex, match.index))
                );
            }
            const token = match[0];
            if (token.startsWith("**") && token.endsWith("**")) {
                const strong = document.createElement("strong");
                strong.textContent = token.slice(2, -2);
                parent.appendChild(strong);
            } else if (token.startsWith("`") && token.endsWith("`")) {
                const code = document.createElement("code");
                code.textContent = token.slice(1, -1);
                parent.appendChild(code);
            }
            lastIndex = tokenRegex.lastIndex;
        }

        if (lastIndex < text.length) {
            parent.appendChild(document.createTextNode(text.slice(lastIndex)));
        }
    }

    function renderFormattedAnswer(container, text) {
        container.textContent = "";
        const lines = String(text || "").split(/\r?\n/);

        let currentList = null;
        let currentListType = null;
        let paragraphLines = [];

        function flushParagraph() {
            if (paragraphLines.length === 0) return;
            const p = document.createElement("p");
            paragraphLines.forEach((line, idx) => {
                if (idx > 0) {
                    p.appendChild(document.createElement("br"));
                }
                appendInlineNodes(p, line);
            });
            container.appendChild(p);
            paragraphLines = [];
        }

        function flushList() {
            if (currentList) {
                container.appendChild(currentList);
                currentList = null;
                currentListType = null;
            }
        }

        for (const rawLine of lines) {
            const trimmed = rawLine.trim();
            const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
            const orderedMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);

            if (!trimmed) {
                flushParagraph();
                flushList();
                continue;
            }

            if (bulletMatch) {
                flushParagraph();
                if (currentListType !== "ul") {
                    flushList();
                    currentList = document.createElement("ul");
                    currentListType = "ul";
                }
                const li = document.createElement("li");
                appendInlineNodes(li, bulletMatch[1]);
                currentList.appendChild(li);
                continue;
            }

            if (orderedMatch) {
                flushParagraph();
                if (currentListType !== "ol") {
                    flushList();
                    currentList = document.createElement("ol");
                    currentListType = "ol";
                }
                const li = document.createElement("li");
                appendInlineNodes(li, orderedMatch[1]);
                currentList.appendChild(li);
                continue;
            }

            flushList();
            paragraphLines.push(rawLine);
        }

        flushParagraph();
        flushList();

        if (!container.hasChildNodes()) {
            const p = document.createElement("p");
            p.textContent = String(text || "");
            container.appendChild(p);
        }
    }

    // ----------------------------------------------------------------------
    // UI Rendering
    // ----------------------------------------------------------------------

    function setLoadingState(loading) {
        isSending = loading;
        statusPill.classList.toggle("thinking", loading);
        statusText.textContent = loading ? "Thinking..." : "Ready";
        updateSendButtonState();
    }

    function updateSendButtonState() {
        const hasText = messageInput.value.trim().length > 0;
        sendBtn.disabled = isSending || !hasText;
    }

    function autoResizeTextarea() {
        messageInput.style.height = "auto";
        const nextHeight = Math.min(messageInput.scrollHeight, 150);
        messageInput.style.height = nextHeight + "px";
    }

    function scrollToBottom() {
        chatViewport.scrollTop = chatViewport.scrollHeight;
    }

    function updateHeaderAndSessionInfo() {
        chatTitle.textContent = activeSession.title || "New Chat";
        sessionIndicator.textContent = "Session: " + activeSession.id.slice(0, 8);
    }

    function createCopyButton(textToCopy) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "copy-btn";
        btn.textContent = "Copy";
        btn.setAttribute("aria-label", "Copy response");

        btn.addEventListener("click", async () => {
            try {
                await navigator.clipboard.writeText(textToCopy);
                btn.textContent = "Copied!";
                btn.classList.add("copied");
                setTimeout(() => {
                    btn.textContent = "Copy";
                    btn.classList.remove("copied");
                }, 1600);
            } catch (_err) {
                btn.textContent = "Unavailable";
                setTimeout(() => {
                    btn.textContent = "Copy";
                }, 1400);
            }
        });

        return btn;
    }

    function createMessageElement(msg) {
        const row = document.createElement("div");
        row.className = "message-row " + msg.role + (msg.isError ? " error" : "");

        const avatar = document.createElement("div");
        avatar.className = "message-avatar";
        avatar.setAttribute("aria-hidden", "true");
        avatar.textContent = msg.role === "user" ? "You" : "AI";

        const body = document.createElement("div");
        body.className = "message-body";

        const meta = document.createElement("div");
        meta.className = "message-meta";

        const sender = document.createElement("span");
        sender.className = "message-sender";
        sender.textContent = msg.role === "user" ? "You" : "PDF Assistant";

        const time = document.createElement("span");
        time.textContent = formatShortTime(msg.timestamp || Date.now());

        meta.appendChild(sender);
        meta.appendChild(time);

        const bubble = document.createElement("div");
        bubble.className = "message-bubble";

        if (msg.isTyping) {
            const typing = document.createElement("div");
            typing.className = "typing-indicator";
            typing.setAttribute("aria-label", "Assistant is thinking");
            typing.appendChild(document.createElement("span"));
            typing.appendChild(document.createElement("span"));
            typing.appendChild(document.createElement("span"));
            bubble.appendChild(typing);
        } else if (msg.role === "user") {
            bubble.textContent = msg.text;
        } else {
            renderFormattedAnswer(bubble, msg.text);
        }

        body.appendChild(meta);
        body.appendChild(bubble);

        if (msg.role === "bot" && !msg.isTyping && !msg.isError && msg.text) {
            const actions = document.createElement("div");
            actions.className = "message-actions";
            actions.appendChild(createCopyButton(msg.text));
            body.appendChild(actions);
        }

        row.appendChild(avatar);
        row.appendChild(body);

        return { row, body, bubble };
    }

    function renderActiveConversation() {
        updateHeaderAndSessionInfo();
        messagesContainer.textContent = "";

        const hasMessages = activeSession.messages.length > 0;
        welcomeScreen.hidden = hasMessages;
        messagesContainer.hidden = !hasMessages;

        if (hasMessages) {
            for (const msg of activeSession.messages) {
                const { row } = createMessageElement(msg);
                messagesContainer.appendChild(row);
            }
            scrollToBottom();
        }
    }

    function renderHistorySidebar() {
        historyList.textContent = "";

        const hasSaved = sessions.length > 0;
        historyEmpty.hidden = hasSaved;
        clearHistoryBtn.hidden = !hasSaved;

        const sorted = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt);

        for (const session of sorted) {
            const li = document.createElement("li");
            li.className =
                "history-item" + (session.id === activeSession.id ? " active" : "");

            const selectBtn = document.createElement("button");
            selectBtn.type = "button";
            selectBtn.className = "history-select-btn";
            selectBtn.title = session.title;

            const iconSpan = document.createElement("span");
            iconSpan.className = "history-item-icon";
            iconSpan.setAttribute("aria-hidden", "true");
            iconSpan.innerHTML =
                '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>';

            const contentSpan = document.createElement("span");
            contentSpan.className = "history-item-content";

            const titleSpan = document.createElement("span");
            titleSpan.className = "history-item-title";
            titleSpan.textContent = session.title || "Untitled Chat";

            const timeSpan = document.createElement("span");
            timeSpan.className = "history-item-time";
            timeSpan.textContent = formatSessionDate(session.updatedAt);

            contentSpan.appendChild(titleSpan);
            contentSpan.appendChild(timeSpan);

            selectBtn.appendChild(iconSpan);
            selectBtn.appendChild(contentSpan);
            selectBtn.addEventListener("click", () => selectSession(session.id));

            const deleteBtn = document.createElement("button");
            deleteBtn.type = "button";
            deleteBtn.className = "history-delete-btn";
            deleteBtn.setAttribute("aria-label", "Delete conversation " + session.title);
            deleteBtn.title = "Delete chat";
            deleteBtn.innerHTML =
                '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path></svg>';
            deleteBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                deleteSession(session.id);
            });

            li.appendChild(selectBtn);
            li.appendChild(deleteBtn);
            historyList.appendChild(li);
        }
    }

    // ----------------------------------------------------------------------
    // Session Actions
    // ----------------------------------------------------------------------

    function persistActiveSession() {
        const existingIndex = sessions.findIndex((s) => s.id === activeSession.id);
        if (existingIndex === -1) {
            sessions.unshift(activeSession);
        } else {
            sessions[existingIndex] = activeSession;
        }
        saveSessions();
        renderHistorySidebar();
    }

    function startNewChat() {
        if (isSending) return;
        activeSession = createDraftSession();
        renderActiveConversation();
        renderHistorySidebar();
        closeMobileSidebar();
        messageInput.focus();
    }

    function selectSession(sessionId) {
        if (isSending) return;
        const found = sessions.find((s) => s.id === sessionId);
        if (!found) return;
        activeSession = found;
        renderActiveConversation();
        renderHistorySidebar();
        closeMobileSidebar();
        messageInput.focus();
    }

    function deleteSession(sessionId) {
        if (isSending) return;
        sessions = sessions.filter((s) => s.id !== sessionId);
        saveSessions();

        if (activeSession.id === sessionId) {
            activeSession = sessions.length > 0 ? sessions[0] : createDraftSession();
            renderActiveConversation();
        }
        renderHistorySidebar();
    }

    function clearAllHistory() {
        if (isSending || sessions.length === 0) return;
        sessions = [];
        saveSessions();
        activeSession = createDraftSession();
        renderActiveConversation();
        renderHistorySidebar();
    }

    // ----------------------------------------------------------------------
    // Sidebar Toggle (Desktop Collapse + Mobile Drawer)
    // ----------------------------------------------------------------------

    function closeMobileSidebar() {
        appShell.classList.remove("sidebar-open");
        if (isMobileViewport()) {
            menuToggleBtn.setAttribute("aria-expanded", "false");
        }
    }

    function toggleSidebar() {
        if (isMobileViewport()) {
            const isOpen = appShell.classList.toggle("sidebar-open");
            menuToggleBtn.setAttribute("aria-expanded", String(isOpen));
        } else {
            const isCollapsed = appShell.classList.toggle("sidebar-collapsed");
            menuToggleBtn.setAttribute("aria-expanded", String(!isCollapsed));
        }
    }

    // ----------------------------------------------------------------------
    // Chat Submission & Backend Integration (POST /chat)
    // ----------------------------------------------------------------------

    async function sendMessage(overrideText) {
        const rawText =
            typeof overrideText === "string" ? overrideText : messageInput.value;
        const message = rawText.trim();

        if (!message || isSending) return;

        const targetSession = activeSession;
        if (targetSession.messages.length === 0) {
            targetSession.title = buildTitleFromMessage(message);
        }

        const userMsg = {
            role: "user",
            text: message,
            timestamp: Date.now()
        };

        targetSession.messages.push(userMsg);
        targetSession.updatedAt = Date.now();
        persistActiveSession();

        if (typeof overrideText !== "string") {
            messageInput.value = "";
            autoResizeTextarea();
        }

        welcomeScreen.hidden = true;
        messagesContainer.hidden = false;
        updateHeaderAndSessionInfo();

        const userEl = createMessageElement(userMsg);
        messagesContainer.appendChild(userEl.row);

        // Animated typing placeholder
        const thinkingEl = createMessageElement({
            role: "bot",
            text: "",
            timestamp: Date.now(),
            isTyping: true
        });
        messagesContainer.appendChild(thinkingEl.row);
        scrollToBottom();

        setLoadingState(true);

        try {
            const response = await fetch("/chat", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    message: message,
                    session_id: targetSession.id
                })
            });

            if (!response.ok) {
                throw new Error("Server returned status " + response.status);
            }

            const data = await response.json();
            const answerText =
                data && typeof data.answer === "string"
                    ? data.answer
                    : "No answer was returned by the server.";

            const botMsg = {
                role: "bot",
                text: answerText,
                timestamp: Date.now()
            };

            targetSession.messages.push(botMsg);
            targetSession.updatedAt = Date.now();
            persistActiveSession();

            const finalBotEl = createMessageElement(botMsg);
            thinkingEl.row.replaceWith(finalBotEl.row);
        } catch (error) {
            const errorMsg = {
                role: "bot",
                text: "Unable to get a response: " + error.message,
                timestamp: Date.now(),
                isError: true
            };

            targetSession.messages.push(errorMsg);
            targetSession.updatedAt = Date.now();
            persistActiveSession();

            const errorEl = createMessageElement(errorMsg);
            thinkingEl.row.replaceWith(errorEl.row);
        } finally {
            setLoadingState(false);
            scrollToBottom();
            messageInput.focus();
        }
    }

    // ----------------------------------------------------------------------
    // Event Listeners
    // ----------------------------------------------------------------------

    chatForm.addEventListener("submit", (e) => {
        e.preventDefault();
        sendMessage();
    });

    messageInput.addEventListener("input", () => {
        autoResizeTextarea();
        updateSendButtonState();
    });

    messageInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    });

    suggestionGrid.addEventListener("click", (e) => {
        const chip = e.target.closest(".suggestion-chip");
        if (!chip) return;
        const prompt = chip.getAttribute("data-prompt");
        if (prompt) {
            sendMessage(prompt);
        }
    });

    newChatBtn.addEventListener("click", startNewChat);
    clearHistoryBtn.addEventListener("click", clearAllHistory);
    menuToggleBtn.addEventListener("click", toggleSidebar);
    sidebarCloseBtn.addEventListener("click", closeMobileSidebar);
    sidebarBackdrop.addEventListener("click", closeMobileSidebar);

    window.addEventListener("resize", () => {
        if (!isMobileViewport()) {
            appShell.classList.remove("sidebar-open");
            const isCollapsed = appShell.classList.contains("sidebar-collapsed");
            menuToggleBtn.setAttribute("aria-expanded", String(!isCollapsed));
        } else {
            const isOpen = appShell.classList.contains("sidebar-open");
            menuToggleBtn.setAttribute("aria-expanded", String(isOpen));
        }
    });

    // Initial Render
    renderActiveConversation();
    renderHistorySidebar();
    updateSendButtonState();
    messageInput.focus();
})();
