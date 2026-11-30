/*
 * The Academorix app screen (embedded in Shopify admin). States: checking, not connected, waiting
 * for approval, connected, error. Plain script, no library; every word comes from the page's own
 * JSON block (#texts, written by the Worker in the merchant's language); nothing is built from
 * data with innerHTML.
 *
 * The handshake is the plugin's (apps/academorix/docs/src/internal/integrations/connect-contract.md): this page asks Academorix'
 * public endpoint for a code for the shop's address, opens the approval page in a new tab, polls
 * for the answer, and then asks this app's Worker to store the approved connection in the shop's
 * app installation, where the theme blocks read it. The code and the poll value live in this
 * page's memory only: never in a cookie, storage, address or log.
 */
(function () {
  "use strict";

  const doc = document;
  const body = doc.body;
  const API = body.getAttribute("data-api") || "";
  const T = JSON.parse(doc.getElementById("texts").textContent || "{}");
  const LANG = doc.documentElement.lang || "en";
  const POLL_MS = 3000;
  const SECRET = /^[A-Za-z0-9_-]{43}$/;

  const VIEWS = ["checking", "idle", "waiting", "connected", "error"];
  function $(id) {
    return doc.getElementById(id);
  }
  function say(key, vars) {
    let text = T[key] || "";
    if (vars) for (const k in vars) text = text.split("{" + k + "}").join(vars[k]);
    return text;
  }

  // --- views ---------------------------------------------------------------------------------

  function show(name, focus) {
    VIEWS.forEach(function (v) {
      $("view-" + v).hidden = v !== name;
    });
    if (focus !== false) {
      const heading = $("view-" + name).querySelector("h1");
      if (heading) heading.focus({ preventScroll: false });
    }
  }
  function notice(key, tone) {
    const box = $("notice");
    if (!key) {
      box.hidden = true;
      return;
    }
    $("notice-text").textContent = say(key);
    box.setAttribute("data-tone", tone || "info");
    box.hidden = false;
  }
  function busy(button, on) {
    button.disabled = on;
    if (on) button.setAttribute("aria-busy", "true");
    else button.removeAttribute("aria-busy");
  }
  function fail(key, canRetry) {
    notice(null);
    $("error-text").textContent = say(key);
    $("retry").hidden = canRetry === false;
    $("reload").hidden = key !== "errorSession" && key !== "errorShopify";
    show("error");
  }

  // --- calls ---------------------------------------------------------------------------------

  function sessionToken() {
    if (!window.shopify || typeof window.shopify.idToken !== "function")
      return Promise.reject({ key: "errorSession" });
    return window.shopify.idToken();
  }

  /** A call to this app's Worker with the session token. Rejects with { key } for the screen. */
  function own(path, method, payload) {
    return sessionToken().then(function (token) {
      const init = { method: method, headers: { authorization: "Bearer " + token } };
      if (payload) {
        init.headers["content-type"] = "application/json";
        init.body = JSON.stringify(payload);
      }
      return fetch(path, init).then(function (res) {
        return res
          .json()
          .catch(function () {
            return {};
          })
          .then(function (data) {
            if (res.ok) return data;
            let key = "errorGeneric";
            if (res.status === 401) key = "errorSession";
            else if (res.status === 429) key = "errorRate";
            else if (data.error === "shopify") key = "errorShopify";
            else if (data.error === "api") key = "errorApi";
            else if (data.error === "site") key = "errorSite";
            throw { key: key, status: res.status, data: data };
          });
      });
    });
  }

  /** A public call to Academorix (no credentials, JSON). */
  function academorix(path, payload) {
    return fetch(API + path, {
      method: "POST",
      credentials: "omit",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }).then(function (res) {
      return res
        .json()
        .catch(function () {
          return {};
        })
        .then(function (data) {
          if (res.ok) return data;
          const key = res.status === 429 ? "errorRate" : "errorGeneric";
          throw { key: key, status: res.status, data: data };
        });
    });
  }

  function errorKey(e) {
    return e && e.key ? e.key : "errorApi";
  }

  // --- helpers -------------------------------------------------------------------------------

  /** An https origin the way Academorix accepts a shop address, or "". */
  function normaliseShop(raw) {
    let text = String(raw || "").trim();
    if (!text || text.length > 300) return "";
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = "https://" + text;
    if (!/^https:\/\/[^/?#@\s\\]+\/?$/i.test(text)) return "";
    try {
      const url = new URL(text);
      if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(url.hostname) || /^[\d.]+$/.test(url.hostname))
        return "";
      return url.origin;
    } catch (e) {
      return "";
    }
  }
  function when(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    try {
      return new Intl.DateTimeFormat(LANG, { dateStyle: "long", timeStyle: "short" }).format(d);
    } catch (e) {
      return d.toLocaleString();
    }
  }
  function clock(ms) {
    try {
      return new Intl.DateTimeFormat(LANG, { timeStyle: "short" }).format(new Date(ms));
    } catch (e) {
      return new Date(ms).toLocaleTimeString();
    }
  }

  // --- connected ---------------------------------------------------------------------------

  function showConnected(data) {
    const c = data.connection;
    $("connected-title").textContent = say("connectedTitle", {
      academy: c.academyName || "Academorix",
    });
    $("row-academy").textContent = c.academyName || "";
    $("row-shop").textContent = c.shop;
    $("row-site").textContent = c.siteHost;
    $("row-key").textContent = c.keyHint;
    const by = c.approvedByName || "";
    $("label-by").hidden = !by;
    $("row-by").hidden = !by;
    $("row-by").textContent = by;
    $("row-on").textContent = when(c.approvedAt);
    const health =
      data.health === "not_listed"
        ? "healthNotListed"
        : data.health === "stopped"
          ? "healthStopped"
          : "";
    $("health").hidden = !health;
    if (health) $("health-text").textContent = say(health);
    $("leave-confirm").hidden = true;
    $("leave").setAttribute("aria-expanded", "false");
    show("connected");
  }

  // --- the handshake -----------------------------------------------------------------------

  let attempt = null; // { code, poll, expires, timer, shop }
  let failures = 0;

  function stopAttempt() {
    if (attempt && attempt.timer) clearTimeout(attempt.timer);
    attempt = null;
    failures = 0;
  }

  function showIdle(noticeKey, tone) {
    stopAttempt();
    notice(noticeKey || null, tone);
    show("idle", !!noticeKey);
  }

  function schedule(mine) {
    mine.timer = setTimeout(function () {
      tick(mine);
    }, POLL_MS);
  }

  function tick(mine) {
    if (attempt !== mine) return;
    if (Date.now() >= mine.expires) return showIdle("noticeExpired", "warning");
    academorix("/sites/connect/poll", { code: mine.code, poll: mine.poll }).then(
      function (answer) {
        if (attempt !== mine) return;
        failures = 0;
        if (answer.state === "pending") return schedule(mine);
        if (answer.state === "declined") return showIdle("noticeDeclined", "warning");
        if (answer.state === "expired") return showIdle("noticeExpired", "warning");
        if (answer.state !== "approved") return fail("errorGeneric");
        // Approved: the Worker reads the answer itself and stores it for the theme blocks.
        own("/api/connection", "POST", { code: mine.code, poll: mine.poll }).then(
          function (saved) {
            if (attempt !== mine) return;
            stopAttempt();
            notice(null);
            showConnected(saved);
          },
          function (e) {
            stopAttempt();
            fail(errorKey(e));
          },
        );
      },
      function (e) {
        if (attempt !== mine) return;
        failures += 1;
        if (e && e.status === 429) {
          stopAttempt();
          return fail("errorRate");
        }
        if (failures >= 5) {
          stopAttempt();
          return fail("errorApi");
        }
        schedule(mine);
      },
    );
  }

  function startConnect(shop) {
    const button = $("connect");
    busy(button, true);
    notice(null);
    academorix("/sites/connect/requests", { platform: "shopify", shop: shop }).then(
      function (started) {
        busy(button, false);
        const approve = String(started.approveUrl || "");
        if (
          !SECRET.test(String(started.code || "")) ||
          !SECRET.test(String(started.poll || "")) ||
          !/^https:\/\/[^\s]+$/.test(approve)
        )
          return fail("errorGeneric");
        const mine = {
          code: started.code,
          poll: started.poll,
          expires: Date.parse(started.expiresAt) || Date.now() + 600000,
          timer: null,
        };
        attempt = mine;
        $("approve-link").setAttribute("href", approve);
        $("waiting-ends").textContent = say("waitingEnds", { time: clock(mine.expires) });
        show("waiting");
        try {
          window.open(approve, "_blank", "noopener,noreferrer");
        } catch (e) {
          /* the visible link is there for a blocked pop-up */
        }
        schedule(mine);
      },
      function (e) {
        busy(button, false);
        if (e && e.status === 400) {
          $("shop-problem").hidden = false;
          $("shop").setAttribute("aria-invalid", "true");
          return $("shop").focus();
        }
        fail(errorKey(e));
      },
    );
  }

  // --- events ------------------------------------------------------------------------------

  $("connect-form").addEventListener("submit", function (event) {
    event.preventDefault();
    const input = $("shop");
    const shop = normaliseShop(input.value);
    if (!shop) {
      $("shop-problem").hidden = false;
      input.setAttribute("aria-invalid", "true");
      return input.focus();
    }
    $("shop-problem").hidden = true;
    input.removeAttribute("aria-invalid");
    input.value = shop;
    startConnect(shop);
  });
  $("shop").addEventListener("input", function () {
    $("shop-problem").hidden = true;
    $("shop").removeAttribute("aria-invalid");
  });
  $("cancel").addEventListener("click", function () {
    showIdle(null);
  });
  $("leave").addEventListener("click", function () {
    const panel = $("leave-confirm");
    panel.hidden = !panel.hidden;
    $("leave").setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden) $("leave-no").focus();
  });
  $("leave-no").addEventListener("click", function () {
    $("leave-confirm").hidden = true;
    $("leave").setAttribute("aria-expanded", "false");
    $("leave").focus();
  });
  $("leave-yes").addEventListener("click", function () {
    const button = $("leave-yes");
    busy(button, true);
    own("/api/disconnect", "POST").then(
      function () {
        busy(button, false);
        load("noticeLeft");
      },
      function (e) {
        busy(button, false);
        fail(errorKey(e));
      },
    );
  });
  $("retry").addEventListener("click", function () {
    load();
  });
  $("reload").addEventListener("click", function () {
    window.location.reload();
  });
  window.addEventListener("pagehide", stopAttempt);

  // --- start -------------------------------------------------------------------------------

  function load(afterNotice) {
    notice(null);
    show("checking", false);
    own("/api/status", "GET").then(
      function (data) {
        if (data.state === "connected") {
          if (afterNotice) notice(afterNotice);
          return showConnected(data);
        }
        $("shop").value = data.suggestedShop || "";
        showIdle(afterNotice || null, "info");
      },
      function (e) {
        fail(errorKey(e));
      },
    );
  }

  load();
})();
