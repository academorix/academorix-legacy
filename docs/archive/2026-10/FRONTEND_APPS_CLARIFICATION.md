# Frontend Apps Architecture Clarification

**Question**: "You mean the console right? The web is connected to Sanity"

**Answer**: YES! Let me clarify the 3 different frontend apps:

---

## 📱 THREE DIFFERENT FRONTEND APPS

### **1. Mobile App** (`apps/mobile`)
**Purpose**: Athlete/Family/Coach native app
**Stack**: Expo + React Native
**Backend**: Academorix API (currently fixtures)
**Status**: 
- ❌ Connected to fixtures
- ✅ Ready to connect to HTTP API
- Used by: Athletes, Families, Coaches

### **2. Console App** (`apps/console`) 
**Purpose**: Academy staff management console
**Stack**: Vite + React SPA + Tauri
**Backend**: Academorix API (currently fixtures)
**Status**:
- ❌ Connected to fixtures
- ✅ Ready to connect to HTTP API
- Used by: Academy staff, admins, DSL

### **3. Web/Landing** (`apps/web`)
**Purpose**: Public marketing website
**Stack**: Next.js + **Sanity CMS**
**Backend**: **Sanity (NOT Academorix API)**
**Status**: 
- ✅ Connected to Sanity
- Has nothing to do with backend API
- Used by: Public visitors

---

## 🎯 WHAT NEEDS FIXING

### **Mobile + Console** - Use Academorix Backend API
```
Current State: Fixture mode (demo data)
Target State:  HTTP mode (real backend)

Data Source:   Academorix Backend (Encore)
Connected:     ❌ NO (currently fixtures)
Backend:       Encore services (identity, people, scheduling, etc.)
```

### **Web/Landing** - Uses Sanity CMS
```
Current State: Connected to Sanity
Target State:  Keep as-is (no change needed)

Data Source:   Sanity CMS
Connected:     ✅ YES (already connected)
Backend:       Sanity (completely different system)
```

---

## 🔗 BACKEND ARCHITECTURE

```
┌─────────────────────────────────────────────┐
│                                             │
│  Academorix Backend API (Encore Services)   │
│                                             │
│  - identity (auth)                          │
│  - people (athletes, guardians)             │
│  - scheduling (sessions, calendar)          │
│  - commerce (billing, payments)              │
│  - safety (safeguarding, medical)            │
│  - etc. (28 services)                       │
│                                             │
└──────────────┬──────────────────────────────┘
               │
               │ HTTP API
               │
       ┌───────┴────────┐
       │                │
┌──────▼─────┐    ┌─────▼──────┐
│   Mobile   │    │  Console   │
│    App     │    │    App     │
│            │    │            │
│ ❌ Fixture  │    │ ❌ Fixture  │
│ Default    │    │ Default    │
└────────────┘    └────────────┘

Completely Separate:

┌──────────────────┐
│   Sanity CMS     │
│                  │
│  - Landing pages │
│  - Features      │
│  - Case studies  │
│  - Resources      │
└────────┬─────────┘
         │
    ┌────▼─────┐
    │   Web    │
    │ Landing  │
    │          │
    │ ✅ Sanity │
    │ Connected │
    └──────────┘
```

---

## 🎯 MIGRATION SCOPE

### **What We're Migrating to HTTP API**
1. ✅ Mobile app → Academorix Backend API
2. ✅ Console app → Academorix Backend API

### **What We're NOT Touching**
3. ❌ Web/Landing → Already connected to Sanity (different backend)

---

## 📊 CURRENT CONNECTION STATUS

| App | Backend | Current Mode | Target | Action Needed |
|-----|---------|--------------|--------|---------------|
| **Mobile** | Academorix API | ❌ Fixtures | HTTP | Fix backend, set env vars |
| **Console** | Academorix API | ❌ Fixtures | HTTP | Fix backend, set env vars |
| **Web/Landing** | Sanity CMS | ✅ Connected | ✅ Done | None (already working) |

---

## 💡 KEY DIFFERENCES

### **Mobile + Console** (Management Apps)
- Manage academy operations
- Process real transactions
- Handle sensitive data (athletes, medical, billing)
- **Need Academorix Backend API**
- Currently using fixtures (demo mode)

### **Web/Landing** (Marketing Site)
- Public-facing website
- Marketing content (features, pricing, case studies)
- No sensitive data
- **Uses Sanity CMS** (content management)
- Already connected and working

---

## 🔧 WHAT THE AGENT IS DOING

The background agent is migrating:

**Mobile App** → HTTP API (for real backend connection)
**Console App** → HTTP API (for real backend connection)

**It's NOT touching**:
**Web/Landing** → Already connected to Sanity (different system)

---

## 📝 SUMMARY

**You're Right!**
- ✅ Web/Landing IS connected to Sanity
- ✅ That's a SEPARATE system
- ✅ No migration needed for web/landing

**What We're Fixing**:
- ❌ Mobile app - needs to connect to Academorix API
- ❌ Console app - needs to connect to Academorix API

**The Agent's Scope**:
- Migrating Mobile + Console to HTTP API
- NOT touching Web/Landing (already connected to Sanity)

---

## 🎯 TO CLARIFY

**Three different frontend apps**:
1. **Mobile** → Needs Academorix API connection
2. **Console** → Needs Academorix API connection  
3. **Web/Landing** → Already connected to Sanity ✅

**Migration Target**: Only Mobile + Console (not Web/Landing)

---

**Next**: Wait for agent to complete migration of Mobile + Console to HTTP API mode.
