let current;

export function showWikiLogin(login) {
    if (current) {
        current.bringToFront();
        current.element?.querySelector("[name=deviceCode]")?.focus();
        return current;
    }
    let pending = false;
    const dialog = new foundry.applications.api.DialogV2({
        id: "khuzoe-wiki-login",
        window: { title: "Accedi alla wiki", icon: "fa-solid fa-book-open" },
        position: { width: 360 },
        form: { closeOnSubmit: false },
        content: `<div class="kh-wiki-code">
            <label for="kh-wiki-code">Codice personale della campagna</label>
            <input id="kh-wiki-code" type="password" name="deviceCode" spellcheck="false"
                autocomplete="off" placeholder="Incolla o scrivi il codice" autofocus>
            <p role="alert" hidden></p>
        </div>`,
        buttons: [
            {
                action: "login", label: "Accedi", icon: "fa-solid fa-right-to-bracket", default: true,
                callback: async () => {
                    if (pending) return;
                    const input = dialog.element.querySelector("[name=deviceCode]");
                    const error = dialog.element.querySelector('[role="alert"]');
                    const code = input.value.trim();
                    pending = true;
                    input.readOnly = true;
                    error.hidden = true;
                    try {
                        if (!code) throw new Error("Inserisci il codice personale.");
                        await login(code);
                        input.value = "";
                        await dialog.close();
                    } catch (reason) {
                        input.readOnly = false;
                        error.textContent = reason?.message || "Accesso non riuscito. Riprova.";
                        error.hidden = false;
                        input.focus();
                        input.select();
                    } finally {
                        pending = false;
                    }
                }
            },
            { action: "cancel", label: "Annulla", icon: "fa-solid fa-xmark", callback: () => dialog.close() }
        ]
    });
    current = dialog;
    dialog.addEventListener("close", () => { if (current === dialog) current = null; }, { once: true });
    dialog.render({ force: true }).catch(error => {
        if (current === dialog) current = null;
        ui.notifications.error(error.message);
    });
    return dialog;
}
