/*
 * Settings, Academorix: Connect, Check connection and Disconnect (apps/academorix/docs/src/internal/integrations/connect-contract.md).
 *
 * These are the only requests the plugin ever makes, and they are made here, in the admin's own
 * browser, on this screen only: PHP makes none, and a visitor's page makes none from this file. All go
 * to Academorix's public API (cfg.api) with no cookie and no credentials. The two one-time values of a
 * connect attempt (code, poll) stay in this tab's memory for at most ten minutes and are never sent to
 * WordPress. The connection's left proof from the approved answer is saved with the key (WordPress keeps
 * it) and sent back only on Disconnect, so Academorix can believe this site left. Plain ES5: there is no
 * build step.
 */
(function (win, doc) {
  "use strict";
  const cfg = win.academorixAdmin;
  if (!cfg || !win.fetch) {
    return;
  }
  const HOUR = 3600;
  const live = doc.getElementById("academorix-live");
  const saveForm = doc.getElementById("academorix-save-connection");
  const cancelButton = doc.getElementById("academorix-cancel");
  const connectButtons = Array.prototype.slice.call(doc.querySelectorAll(".academorix-connect"));
  let running = false;
  let timer = null;
  let tab = null;

  /* An Academorix console (the origin of an approval page): https on the console hosts (one label
     before the domain, never a public site host `<slug>.sites.academorix.com`; never a `-staging`
     label either, so never a staging site `<slug>-sites-staging.academorix.com`, ACA-2171), or a
     local address. The same pattern as `academorix_widgets_is_console_origin` in settings.php. */
  const CONSOLE =
    /^(https:\/\/((?![a-z0-9-]*-staging\.)[a-z0-9-]+\.academorix\.(com|online)|staging\.console\.academorix\.com)|http:\/\/(localhost|127\.0\.0\.1|[a-z0-9-]+\.localhost)(:\d{2,5})?)$/;
  const TOKEN = /^[A-Za-z0-9_-]{43}$/;

  function say(text) {
    if (live) {
      live.textContent = text;
    }
  }

  function postJson(path, body, extra) {
    const options = {
      method: "POST",
      mode: "cors",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    };
    if (extra) {
      options.keepalive = true;
    }
    return fetch(cfg.api + path, options).then(function (res) {
      if (!res.ok) {
        throw new Error(String(res.status));
      }
      return res.json();
    });
  }

  function setBusy(busy) {
    running = busy;
    connectButtons.forEach(function (b) {
      b.disabled = busy;
    });
    if (cancelButton) {
      cancelButton.hidden = !busy;
      cancelButton.textContent = cfg.strings.cancel;
    }
  }

  function stop(message) {
    win.clearInterval(timer);
    timer = null;
    setBusy(false);
    say(message || "");
  }

  /* The answer, handed to WordPress's own save handler (a nonce and the checks in PHP). */
  function save(answer, consoleOrigin) {
    if (!saveForm) {
      return;
    }
    const values = {
      key: answer.key,
      shop: answer.shop,
      site_host: answer.siteHost,
      academy: answer.academyName,
      by: answer.approvedByName,
      at: answer.approvedAt,
      console: consoleOrigin,
      left_proof: TOKEN.test(String(answer.leftProof || "")) ? answer.leftProof : "",
    };
    Object.keys(values).forEach(function (name) {
      const field = saveForm.elements[name];
      if (field) {
        field.value = String(values[name] || "");
      }
    });
    saveForm.submit();
  }

  function poll(request, consoleOrigin) {
    const until = Date.parse(request.expiresAt);
    let busy = false;
    timer = win.setInterval(function () {
      if (busy) {
        return;
      }
      if (until && Date.now() > until) {
        stop(cfg.strings.tooLong);
        return;
      }
      busy = true;
      postJson("/sites/connect/poll", { code: request.code, poll: request.poll })
        .then(function (answer) {
          busy = false;
          if (!running) {
            return;
          }
          if (answer.state === "approved") {
            stop("");
            save(answer, consoleOrigin);
          } else if (answer.state === "declined") {
            stop("");
          } else if (answer.state === "expired") {
            stop(cfg.strings.tooLong);
          }
        })
        .catch(function () {
          busy = false;
        });
    }, 2500);
  }

  function connect() {
    if (running) {
      return;
    }
    setBusy(true);
    say(cfg.strings.waiting);
    // Opened in the click itself so the browser does not block it; pointed at the approval page below.
    tab = win.open("", "_blank");
    const body = { platform: "wordpress", shop: cfg.shop };
    if (cfg.returnPath) {
      body.returnPath = cfg.returnPath;
    }
    postJson("/sites/connect/requests", body)
      .then(function (request) {
        const url = new URL(String(request.approveUrl), win.location.href);
        if (!TOKEN.test(request.code) || !TOKEN.test(request.poll) || !CONSOLE.test(url.origin)) {
          throw new Error("answer");
        }
        if (tab) {
          tab.opener = null;
          tab.location.href = url.href;
        } else {
          win.open(url.href, "_blank", "noopener");
        }
        poll(request, url.origin);
      })
      .catch(function () {
        if (tab) {
          tab.close();
        }
        stop(cfg.strings.unreachable);
      });
  }

  /* Is this site still on the key's allowed sites? (the contract's address 3; a one-level wildcard counts) */
  function listed(sites, shop) {
    return (sites || []).some(function (site) {
      if (site === shop) {
        return true;
      }
      const wild = /^https:\/\/\*\.(.+)$/.exec(site);
      const origin = /^https:\/\/([a-z0-9-]+)\.(.+)$/.exec(shop);
      return !!wild && !!origin && origin[2] === wild[1];
    });
  }

  function remember(result) {
    const data = new URLSearchParams();
    data.set("action", "academorix_widgets_status");
    data.set("_ajax_nonce", cfg.statusNonce);
    data.set("result", result);
    return fetch(cfg.ajaxUrl, { method: "POST", credentials: "same-origin", body: data });
  }

  function check(manual) {
    if (!cfg.key || !cfg.siteHost) {
      return;
    }
    const url =
      cfg.api +
      "/sites/widget-access?host=" +
      encodeURIComponent(cfg.siteHost) +
      "&key=" +
      encodeURIComponent(cfg.key);
    fetch(url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" })
      .then(function (res) {
        if (res.status === 404) {
          return "revoked";
        }
        if (!res.ok) {
          throw new Error(String(res.status));
        }
        return res.json().then(function (answer) {
          return listed(answer.sites, cfg.shop) ? "connected" : "not_listed";
        });
      })
      .then(function (result) {
        const changed = result !== cfg.status;
        return remember(result).then(function () {
          if (manual || changed) {
            win.location.reload();
          }
        });
      })
      .catch(function () {
        if (manual) {
          say(cfg.strings.unreachable);
        }
      });
  }

  connectButtons.forEach(function (button) {
    button.addEventListener("click", connect);
  });
  if (cancelButton) {
    cancelButton.addEventListener("click", function () {
      stop("");
    });
  }
  const checkButton = doc.getElementById("academorix-check");
  if (checkButton) {
    checkButton.addEventListener("click", function () {
      check(true);
    });
  }
  // Once an hour, and when the page opens after that.
  if (cfg.key && Math.floor(Date.now() / 1000) - cfg.checkedAt > HOUR) {
    check(false);
  }

  /* Disconnect tells Academorix the shop left (best effort, with the connection's left proof when the
     plugin has one, so the academy's console believes it), then forgets the key here. */
  const disconnect = doc.getElementById("academorix-disconnect");
  if (disconnect) {
    let sending = false;
    disconnect.addEventListener("submit", function (event) {
      if (sending || !cfg.key || !cfg.siteHost) {
        return;
      }
      event.preventDefault();
      sending = true;
      const done = function () {
        disconnect.submit();
      };
      win.setTimeout(done, 1500);
      const body = { host: cfg.siteHost, key: cfg.key, shop: cfg.shop };
      if (TOKEN.test(String(cfg.leftProof || ""))) {
        body.leftProof = cfg.leftProof;
      }
      postJson("/sites/connect/left", body, true).then(done, done);
    });
  }
})(window, document);
