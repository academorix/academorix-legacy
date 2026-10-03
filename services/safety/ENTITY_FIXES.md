# Safety Service Entity Import Fixes

## Entity Mappings (What's imported → What's actually exported)

### Pickup Authorisations
- `AuthorisationRow` → `PickupAuthorisationRow`
- `Authorisation` → (type alias needed)

### Pickup Codes
- `CodeRow` → `PickupCodeRow`
- `Code` → (type alias needed)

### Pickup Events
- `PickupEventEntity` → `PickupEventRow`

### Safeguarding Cases
- `CaseRow` → `SafeguardingCaseRow`
- `Case` → (type alias needed)

### Emergency Broadcasts
- `BroadcastRow` → `EmergencyBroadcastRow`
- `RecipientRow` → `EmergencyAcknowledgementRow`
- `Broadcast` → (type alias needed)
- `Recipient` → (type alias needed)

### Staff Credentials
- `CredentialRow` → `StaffCredentialRow`

### Access Log
- `AccessRow` → `AccessLogRow` (already correct)

### Incident Reports
- `IncidentRow` → `IncidentReportRow`
- `Incident` → (type alias needed)

### Consents
- `ConsentRow` → `ConsentRecordRow`

### Read Model Entities (imported but not exported from safety/entities.ts)
These need to be imported from different locations or omitted:
- `AthleteRow` - should come from people service
- `AthleteTeamRow` - should come from people service
- `DirectoryRow` - should come from people service
- `DslRow` - internal, should exist
- `GuardianRow` - should come from people service
- `SettingsRow` - should exist in safety
- `StaffRow` - should come from people service

### Non-existent Entities
- `CounterRow` - appears to be an error
- `MarkRow` - appears to be an error
- `StartRow` - appears to be an error

## Files to Fix

1. **coach.ts** - Lines 63-72
2. **console.ts** - Lines 49-59
3. **core.ts** - Lines 26-34
4. **family.ts** - Lines 45-53
5. **internal.ts** - Lines 48-56
6. **isolation.test.ts** - Line 5
7. **safety.test.ts** - Line 7
