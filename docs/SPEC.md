# Basic 365
## Product & Technical Specification

**Version:** 1.0 — Requirements baseline  
**Status:** Planning / Pre-development

---

# 1. Product overview

Basic 365 is a lightweight, personal activity and progress tracking application.

Its purpose is to help users connect everyday actions with longer-term goals through simple tracking, meaningful reflections and visual progress.

The application combines:

- Daily and recurring activity tracking.
- Flexible activity records and measurements.
- Personal goals and progress monitoring.
- Daily reflections.
- Yearly activity heatmap.
- Religious calendar and fasting tracking.
- Personal wishlist.
- Offline-first access and optional cloud synchronisation.

### Product principles

1. **Simple to use:** Recording an activity should take as little effort as possible.
2. **Flexible tracking:** Different activities need different input methods.
3. **Progress over perfection:** Missed activities should not make users feel punished.
4. **Local-first:** The application remains usable without an account or internet connection.
5. **Goal-oriented:** Everyday activities can contribute to meaningful long-term goals.
6. **Lightweight:** Prioritise performance, minimal dependencies and low server resource consumption.

# 2. Target users and access model

Basic 365 is a public multi-user application.

### Guest users

- Can start using the application immediately.
- No registration required.
- Data stored locally in IndexedDB.
- Can use the application offline.
- Can install the application as a PWA.

### Registered users

- Email/password registration.
- Google sign-in.
- Cloud data backup and synchronisation.
- Access data across multiple devices.
- Offline access using locally cached data.

### Guest-to-account migration

When a guest registers:

1. Identify existing local data.
2. Authenticate the user.
3. Upload local records to the account.
4. Check existing IDs to prevent duplicates.
5. Verify successful migration.
6. Preserve local data until cloud migration is confirmed.

# 3. Functional requirements

## 3.1 Activity management

Users can create their own activities.

Examples:

| Category | Activity | Tracking method |
|---|---|---|
| Religion | Subuh | Checkbox |
| Religion | Quran reading | Pages / duration |
| Health | Swimming | Distance / duration |
| Health | Jogging | Distance / duration |
| Fitness | Push-ups | Repetitions |
| Health | Weight | Weight measurement |
| Lifestyle | Reading | Pages / duration |

### Supported input types

- Checkbox / completion.
- Duration.
- Distance.
- Repetitions.
- Weight.
- Quantity / counter.
- Numeric measurement.
- Journal / notes.

An activity may support more than one measurement, such as swimming distance and duration.

### Activity scheduling

Supported schedules:

- Daily.
- Weekly.
- Monthly.
- Custom schedule.
- No schedule.

Weekly scheduling supports:

- Fixed days, such as Monday, Wednesday and Friday.
- Flexible weekly targets, such as three sessions per week.

Activities without schedules can still be recorded whenever the user wants.

### Multiple records

An activity can have multiple records on the same day.

For example:

| Date | Activity | Record |
|---|---|---:|
| Monday | Swimming | 300 m |
| Monday | Swimming | 400 m |
| Wednesday | Swimming | 700 m |

Each record retains its actual timestamp.

## 3.2 Activity status and reminders

Scheduled activities appear according to their scheduled time.

The system supports:

- Upcoming.
- Pending.
- Overdue.
- Completed.
- Missed.
- Skipped.

Overdue activities remain visible until the user updates their status.

Users can mark activities completed, missed or skipped.

Reminders support:

- In-app prompts.
- Optional browser notifications.

Browser notifications require user permission and depend on device and browser support.

## 3.3 Goals and progress

Goals represent longer-term achievements or improvements.

Examples:

| Goal | Goal type | Progress method |
|---|---|---|
| Reach 75 kg | Reach a number | Current measurement vs target |
| Swim 1 km per session | Reach a number | Best single-session distance |
| Swim 20 km this year | Accumulate a total | Cumulative distance |
| Read 12 books | Complete a milestone | Completed books |
| Exercise 3 times weekly | Maintain a habit | Weekly session count |

### Goal requirements

- One goal can have multiple supporting activities.
- One activity can support multiple goals.
- A record can contribute to multiple goal calculations without duplicate entry.
- Different goal types use appropriate progress calculation methods.
- Goals can span multiple years.
- Annual dashboards can display progress within a selected year without resetting the goal.

### Example: Swimming

Goal A: Swim 1 km per session.

The user records:

- First record: 300 m.
- Second record: 400 m.
- Later session: 700 m.
- Eventually: 1 km in one session.

The goal measures the best single-session result, not the sum of different sessions.

Goal B: Accumulate 20 km of swimming.

The same swimming records contribute to the cumulative total.

### Goal overview

Each goal should display:

- Goal title.
- Target value.
- Current progress.
- Progress percentage, where meaningful.
- Start date.
- Target date, if applicable.
- Supporting activities.
- Historical progress.

## 3.4 Records and reflections

Every activity record can contain:

- Actual measurement.
- Date and time.
- Completion status.
- Predefined reflection tags.
- Optional free-text notes.

Reflections are supported at two levels:

**Activity-specific reflection**

Example:

- Went well: Solat berjemaah.
- Went well: Solat di surau.
- Needs improvement: Solat lewat.

**Daily reflection**

An optional journal summarising the entire day.

Users can edit previous records and reflections.

Predefined tags and free-text notes are both supported.

## 3.5 Dashboard

The dashboard prioritises daily activities.

Recommended hierarchy:

1. Today's date and daily progress.
2. Today's scheduled activities.
3. Upcoming and overdue activities.
4. Goal progress overview.
5. Yearly activity heatmap.
6. Recent reflections.
7. Wishlist summary.

### Yearly heatmap

Inspired by GitHub's contribution heatmap.

Requirements:

- Display an entire year.
- Use completion percentage for colour intensity.
- Show actual completion counts when inspecting a date.
- Support category filtering.
- Clicking a date displays a daily summary.
- Users can expand the summary to see complete activity records and reflections.

Heatmap percentage:

`Completed scheduled activities / Total applicable scheduled activities × 100`

Important: Unscheduled activities should not automatically increase the denominator.

Missed and skipped activities should not count as completed.

Days without applicable scheduled activities should have a neutral representation rather than an artificial zero-completion result.

## 3.6 Religious calendar and fasting

Support Malaysian Islamic calendar presets and custom religious events.

Examples:

- Ramadan.
- Ayyamul Bidh (13th, 14th and 15th Hijri).
- Tasua (9 Muharram).
- Asyura (10 Muharram).
- Arafah (9 Zulhijjah).
- Six days of Syawal.
- Mondays and Thursdays.

### Calendar requirements

- Include Malaysian Islamic calendar presets.
- Use JAKIM-published calendar information as the primary reference where available.
- Account for official moon-sighting announcements and date adjustments.
- Distinguish calculated dates from officially confirmed or adjusted dates.
- Allow users to create custom events.
- Allow manual fasting records even when no calendar event exists.

### Fasting tracking

A fasting record includes:

- Date.
- Fasting type.
- Completion status.
- Optional notes.

The calendar can suggest the relevant fasting type for a date.

Users remain free to edit or create their own fasting records.

## 3.7 Wishlist

Wishlist is separate from Goals.

- Goals represent what users want to achieve.
- Wishlist represents what users want to buy, own or experience.

Examples:

- Running shoes.
- Camera.
- New car.
- Television.
- Travel experience.

### Capture-first approach

Only the title is required.

Optional fields:

- Description.
- Image.
- Link.
- Estimated cost.
- Actual purchase cost.
- Category.
- Priority.
- Status.

Priority:

- Low.
- Medium.
- High.

Status:

- Considering.
- Planned.
- Purchased.
- Cancelled.

### Wishlist organisation

Support both:

- Central wishlist containing all items.
- Annual wishlist views, such as 2026 and 2027.

Unfinished items can be carried forward without creating duplicate records.

Actual purchase cost is optional.

The application can display:

- Total estimated cost.
- Total actual spending.
- Purchased items.
- Remaining wishlist items.

# 4. User flows

## 4.1 First-time guest experience

1. User opens Basic 365.
2. Application starts without registration.
3. User sees an initial dashboard.
4. User selects suggested activities or creates their own.
5. User begins recording activities.
6. Data is stored locally.

## 4.2 Creating an activity

1. Open Activity Management.
2. Select an existing template or create a custom activity.
3. Enter activity name.
4. Select category.
5. Choose tracking method.
6. Configure measurement units.
7. Configure schedule, if needed.
8. Save activity.

## 4.3 Daily activity recording

1. Open dashboard.
2. View today's scheduled activities.
3. Select an activity.
4. Record completion or measurement.
5. Add optional reflection tags.
6. Add optional notes.
7. Save record.
8. Dashboard updates immediately.

## 4.4 Goal creation

1. Open Goals.
2. Create a goal.
3. Select goal type.
4. Set target.
5. Select progress calculation method appropriate to the goal.
6. Connect supporting activities.
7. Set optional start and target dates.
8. Save goal.

## 4.5 Missed activity

1. Activity reaches its scheduled time.
2. It remains pending until its scheduled completion window expires.
3. It becomes overdue.
4. User can mark it completed, missed or skipped.
5. The status is reflected in the dashboard and heatmap.

## 4.6 Guest registration

1. User selects Register.
2. Chooses email/password or Google.
3. Application authenticates the user.
4. Local data is synchronised with the account.
5. Migration is verified.
6. Cloud sync becomes available.

## 4.7 Wishlist capture

1. Open Wishlist.
2. Enter title.
3. Optionally select category and priority.
4. Save.
5. Add additional details later if needed.

# 5. Technical architecture

## 5.1 Technology stack

| Layer | Technology |
|---|---|
| Backend | Go |
| Frontend | Svelte 5 |
| Styling | Tailwind CSS |
| Database | PostgreSQL |
| Local database | IndexedDB |
| Web application | PWA |
| Web server | Nginx |
| API | REST / JSON |
| Authentication | Email/password + Google |
| Deployment | Linux VPS |

### Architecture principles

- Keep the backend lightweight.
- Minimise external dependencies.
- Avoid heavyweight frontend component libraries.
- Prefer compiled production assets.
- Use lazy loading where appropriate.
- Support offline functionality.
- Keep API responses small.
- Use database indexes for frequently accessed records.

## 5.2 High-level architecture

```text
                 User / Browser
                       |
                       v
                Svelte 5 PWA
                       |
             +---------+---------+
             |                   |
             v                   v
          IndexedDB          Sync Engine
             |                   |
             |                   v
             |              Go REST API
             |                   |
             |                   v
             |              PostgreSQL
             |                   |
             +---- Offline ------+
```

Nginx serves static frontend assets and reverse-proxies API requests to Go.

# 6. Proposed data model

Use UUID identifiers for records, with timestamps and ownership information where applicable.

| Entity | Purpose |
|---|---|
| users | Registered accounts |
| user_devices | Device and installation information |
| categories | Activity categories |
| activities | Activity definitions |
| activity_schedules | Recurrence and scheduling rules |
| activity_records | Actual measurements and completion records |
| activity_statuses | Scheduled occurrence statuses |
| reflection_tags | Predefined reflection tags |
| record_reflection_tags | Tags attached to records |
| activity_reflections | Activity-specific reflections |
| daily_reflections | Daily journal entries |
| goals | Goal definitions and targets |
| goal_activities | Many-to-many goal/activity relationships |
| goal_progress | Goal progress snapshots or calculated results |
| calendar_events | Religious and custom events |
| fasting_records | Fasting history |
| wishlist_items | Wishlist entries |
| wishlist_years | Annual wishlist associations |
| sync_operations | Sync queue and operation tracking |

### Important relationships

```text
User
 ├── Activities
 │    ├── Schedules
 │    ├── Records
 │    │    └── Activity Reflections
 │    └── Statuses
 │
 ├── Goals
 │    └── Goal Activities
 │          └── Activities
 │
 ├── Daily Reflections
 ├── Fasting Records
 ├── Calendar Events
 └── Wishlist Items
       └── Wishlist Years
```

### Data modelling recommendations

- Store actual records separately from activity definitions.
- Store goal-to-activity relationships in a junction table.
- Keep activity measurements typed and validated.
- Store timestamps in UTC and retain the user's timezone for scheduling and display.
- Use soft deletion or tombstones for synchronised records.
- Preserve the actual record date when users enter overdue measurements.
- Store event date source and confirmation status for Islamic calendar adjustments.

# 7. API outline

Use versioned REST endpoints under `/api/v1`.

## Authentication

```text
POST   /api/v1/auth/register
POST   /api/v1/auth/login
POST   /api/v1/auth/google
POST   /api/v1/auth/logout
POST   /api/v1/auth/refresh
GET    /api/v1/auth/me
```

## Activities

```text
GET    /api/v1/activities
POST   /api/v1/activities
GET    /api/v1/activities/{id}
PATCH  /api/v1/activities/{id}
DELETE /api/v1/activities/{id}
```

## Schedules

```text
GET    /api/v1/activities/{id}/schedules
POST   /api/v1/activities/{id}/schedules
PATCH  /api/v1/schedules/{id}
DELETE /api/v1/schedules/{id}
```

## Activity records

```text
GET    /api/v1/records
POST   /api/v1/records
GET    /api/v1/records/{id}
PATCH  /api/v1/records/{id}
DELETE /api/v1/records/{id}
```

## Goals

```text
GET    /api/v1/goals
POST   /api/v1/goals
GET    /api/v1/goals/{id}
PATCH  /api/v1/goals/{id}
DELETE /api/v1/goals/{id}

POST   /api/v1/goals/{id}/activities
DELETE /api/v1/goals/{id}/activities/{activityId}
GET    /api/v1/goals/{id}/progress
```

## Reflections

```text
GET    /api/v1/reflections
POST   /api/v1/reflections
PATCH  /api/v1/reflections/{id}
DELETE /api/v1/reflections/{id}
```

## Dashboard

```text
GET    /api/v1/dashboard/today
GET    /api/v1/dashboard/heatmap
GET    /api/v1/dashboard/date/{date}
GET    /api/v1/dashboard/goals
```

## Calendar and fasting

```text
GET    /api/v1/calendar/events
POST   /api/v1/calendar/events
PATCH  /api/v1/calendar/events/{id}
DELETE /api/v1/calendar/events/{id}

GET    /api/v1/fasting
POST   /api/v1/fasting
PATCH  /api/v1/fasting/{id}
```

## Wishlist

```text
GET    /api/v1/wishlist
POST   /api/v1/wishlist
PATCH  /api/v1/wishlist/{id}
DELETE /api/v1/wishlist/{id}

POST   /api/v1/wishlist/{id}/carry-forward
```

## Synchronisation

```text
GET    /api/v1/sync/pull
POST   /api/v1/sync/push
GET    /api/v1/sync/status
```

These are proposed endpoint contracts. Request and response schemas will be defined during implementation planning.

# 8. Offline and cloud synchronisation

## 8.1 Local-first approach

IndexedDB is the primary working data store on the client.

Every user action should:

1. Update local data immediately.
2. Update the interface optimistically.
3. Add a synchronisation operation to the local outbox.
4. Attempt cloud sync when connectivity is available.

This avoids making the application dependent on API response times.

## 8.2 Synchronisation design

Use:

- UUIDs generated on the client.
- Installation/device IDs.
- Operation IDs for idempotency.
- Server revision numbers.
- Last successful sync cursor.
- Tombstones for deleted records.
- Retry handling for failed operations.

### Push

Client sends local changes to the API.

The API validates ownership, permissions and data structure before committing changes.

### Pull

Client requests server changes since its last sync cursor.

The client applies valid changes to IndexedDB.

### Conflict handling

Recommended approach:

- Avoid silent overwrites.
- Detect concurrent modifications using record versions.
- Automatically merge independent changes where safe.
- Retain conflicting versions when both sides changed the same record.
- Allow the user to resolve conflicts.
- Keep operations idempotent to avoid duplicate records.

Activity records should not be deduplicated solely by measurement value: two identical measurements can represent two genuine sessions.

## 8.3 Guest migration

Use the same UUIDs for migrated records.

The server should recognise previously uploaded IDs and avoid creating duplicates.

Do not delete guest data until migration verification succeeds.

# 9. Privacy, security and data portability

### Security

- HTTPS everywhere.
- Secure password hashing using Argon2id or an equivalent modern password hashing scheme.
- Secure session and token handling.
- OAuth/OIDC validation for Google sign-in.
- Per-user data access controls.
- Server-side input validation.
- Rate limiting on authentication endpoints.
- Database backups.
- Secure file upload validation.

### Privacy

- Guest data remains local unless the user registers or explicitly exports it.
- Registered data is accessible only to its authorised account.
- Avoid collecting unnecessary personal information.
- Provide clear data and account deletion controls.
- Do not expose activity records publicly.

### Export and backup

Support:

- JSON export for complete data portability.
- CSV export for selected records and activity history.
- Account backup and restoration strategy.

Account deletion must include associated personal records and define a clear backup-retention policy.

# 10. User interface and design direction

### Design philosophy

Minimal, calm and distraction-free.

Inspiration:

- Linear.
- GitHub activity heatmap.
- Apple Health.
- Notion.

### Interface requirements

- Mobile-first responsive layout.
- Light and dark themes.
- Follow system theme by default.
- System fonts.
- Selective Lucide icons.
- Custom lightweight design system.
- Minimal animations.
- Respect reduced-motion preferences.
- Accessible controls and readable typography.
- Fast loading and minimal frontend JavaScript.

### Main navigation proposal

1. Dashboard.
2. Activities.
3. Goals.
4. Calendar.
5. Wishlist.
6. Settings.

# 11. Phased development plan

## Phase 0 — Foundation

- Repository and project structure.
- Go backend foundation.
- Svelte 5 frontend.
- PostgreSQL setup.
- Nginx configuration.
- Authentication architecture.
- IndexedDB setup.
- PWA foundation.
- Design system.

**Outcome:** Running application foundation.

## Phase 1 — MVP: Core activity tracking

- Guest-first access.
- Activity creation and editing.
- Activity categories.
- Input types.
- Daily and weekly schedules.
- Multiple activity records.
- Activity status management.
- Basic dashboard.
- Local-first storage.
- Basic reflections.

**Outcome:** Users can track everyday activities without creating an account.

## Phase 2 — Goals and progress

- Goal creation.
- Goal types.
- Goal progress calculations.
- Multiple supporting activities.
- Multi-year goals.
- Goal dashboard.
- Activity-to-goal progress relationships.

**Outcome:** Users can connect activities with longer-term goals.

## Phase 3 — Heatmap and calendar

- Yearly heatmap.
- Completion percentage calculations.
- Category filters.
- Historical date details.
- Religious calendar presets.
- Custom events.
- Fasting tracking.
- Date adjustment mechanism for official Malaysian calendar updates.

**Outcome:** Full yearly activity and religious calendar experience.

## Phase 4 — Wishlist and reminders

- Capture-first wishlist.
- Annual wishlist views.
- Carry-forward functionality.
- Estimated and actual purchase costs.
- In-app reminders.
- Browser notifications.

**Outcome:** Personal planning and reminder features.

## Phase 5 — Accounts and cloud synchronisation

- Email/password registration.
- Google sign-in.
- Guest migration.
- Cloud API.
- Sync engine.
- Conflict handling.
- Multi-device support.
- Account export and deletion.

**Outcome:** Registered users can access their data across devices.

## Phase 6 — Optimisation and release

- Performance profiling.
- Database query optimisation.
- Security testing.
- Offline testing.
- Sync reliability testing.
- Backup restoration testing.
- Accessibility review.
- Production deployment.
- Monitoring and error reporting.

**Outcome:** Production-ready public application.

# 12. MVP scope

The first release should focus on making daily tracking genuinely useful.

### Must have

- Guest access.
- Local IndexedDB storage.
- Create and edit activities.
- Multiple input types.
- Daily and weekly schedules.
- Multiple records.
- Activity status management.
- Daily reflections.
- Basic dashboard.
- Responsive PWA interface.

### Later releases

- Advanced goal calculations.
- Multi-year goals.
- Yearly heatmap.
- Religious calendar integration.
- Fasting presets.
- Wishlist.
- Browser notifications.
- Cloud synchronisation.
- Google sign-in.
- Advanced export and backup.

The MVP should not be delayed by implementing every feature at once.

# 13. Product success criteria

Basic 365 should be evaluated by whether users can consistently record meaningful activities without excessive effort.

Suggested product metrics:

- Time required to record a common activity.
- Daily and weekly active users.
- Activity completion and recording frequency.
- Percentage of users returning after their first week.
- Goal creation and progress tracking engagement.
- Offline operation reliability.
- Sync success and conflict rates.
- Application load performance.

**Core product objective: Make tracking simple enough that users actually keep doing it.**
