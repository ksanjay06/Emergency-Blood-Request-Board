# LifeLine – Emergency Blood Request Board

A real-time emergency blood request and donor matching platform built for hospitals and city communities (Chennai first) using Node.js, Express, Socket.IO, SQLite (`better-sqlite3`), and vanilla HTML/CSS/JavaScript.

> **Medical Disclaimer:** LifeLine connects donors and patients. Always verify requests with the hospital's blood bank before donating.

---

## Tech Stack

- **Backend:** Node.js + Express
- **Real-time:** Socket.IO (JWT-authenticated handshakes + `user_<id>` rooms)
- **Database:** SQLite via `better-sqlite3` (`bloodboard.db`, WAL mode, foreign keys ON)
- **Auth & Security:** `jsonwebtoken` (7-day JWT), `bcrypt` (10 salt rounds), `helmet` CSP, `express-rate-limit`
- **Frontend:** Plain HTML5, CSS3 (custom properties + dark mode), vanilla JavaScript, Chart.js (CDN), Google Fonts (`Poppins` + `Inter`)

---

## Setup Steps

1. **Install dependencies:**
   ```bash
   npm install
   ```
   *(On Windows PowerShell with script execution disabled, run `npm.cmd install`.)*

2. **Configure environment variables:**
   Copy `.env.example` to `.env` if needed and set a strong `JWT_SECRET`:
   ```env
   PORT=3000
   JWT_SECRET=replace_with_a_long_random_secret_string
   ```

3. **Seed demo data (optional, for testing only):**
   ```bash
   node seed.js
   ```
   `seed.js` is safe to re-run and recreates demo data cleanly. *Seed accounts are for testing only; real users register themselves via `/register`.*

4. **Start the server:**
   ```bash
   npm start
   ```
   Open `http://localhost:3000` in your browser.

---

## Demo Login Accounts (`seed.js`)

| Role | Name | Email | Password | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Admin** | LifeLine Admin | `admin@demo.com` | `Admin@123` | Full `/admin` console |
| **Requester** | Rajeshwari Venkat | `rajeshwari.req@demo.com` | `Demo@1234` | Has sample requests |
| **Requester** | Mohammed Irfan | `irfan.req@demo.com` | `Demo@1234` | Has sample requests |
| **Donor** | Karthik Subramanian | `karthik.donor@demo.com` | `Demo@1234` | `O+`, Adyar, eligible |
| **Donor** | Divya Lakshmi | `divya.donor@demo.com` | `Demo@1234` | `A+`, T. Nagar, 3 donations |
| **Donor** | Praveen Kumar | `praveen.donor@demo.com` | `Demo@1234` | `B+`, Velachery, **ineligible (donated 15 days ago)** |
| **Donor** | Nandhini Raj | `nandhini.donor@demo.com` | `Demo@1234` | `O-`, Anna Nagar, universal donor |
| **Donor** | Suresh Babu | `suresh.donor@demo.com` | `Demo@1234` | `AB+`, Tambaram, **availability OFF** |
| **Donor** | Ananya Krishnan | `ananya.donor@demo.com` | `Demo@1234` | `B-`, Guindy, eligible |

---

## Matching Logic & Privacy Rules (`utils/compatibility.js`)

### Blood Group Compatibility (Donor → Recipient)
- **O-** → All 8 blood groups (`O-`, `O+`, `A-`, `A+`, `B-`, `B+`, `AB-`, `AB+`)
- **O+** → `O+`, `A+`, `B+`, `AB+`
- **A-** → `A-`, `A+`, `AB-`, `AB+`
- **A+** → `A+`, `AB+`
- **B-** → `B-`, `B+`, `AB-`, `AB+`
- **B+** → `B+`, `AB+`
- **AB-** → `AB-`, `AB+`
- **AB+** → `AB+`

*(Note: Real clinical plasma compatibility is reversed compared to red blood cell compatibility; this project intentionally uses the RBC table across `whole_blood`, `platelets`, and `plasma` for simplified board matching.)*

### Donor Eligibility (All 7 Must Be True)
1. Donor's blood group is compatible with the requested blood group.
2. Donor and request are in the same city (case-insensitive, trimmed).
3. Donor `is_available = 1`.
4. `last_donated` is `NULL` or at least **90 days** ago.
5. Donor age is **18–65** and weight is **at least 45 kg**.
6. Donor account is not blocked (`is_blocked = 0`).
7. Donor is not the requester themselves.

### Contact Privacy
- Requester `contact_phone` is withheld from donors until the donor clicks **"I can donate"** (`accepted`).
- Donor `phone` is withheld from the requester unless the donor's response status is `accepted` or `donated`.
- Once revealed, both parties see tap-to-call (`tel:`) and WhatsApp (`wa.me`) buttons.

---

## Socket.IO Real-Time Events

- **Authentication:** Client connects with `io({ auth: { token } })`. Server verifies the JWT, rejects invalid/blocked accounts, and joins the socket to room `user_<id>`.
- **Events:**
  - `new_request` → pushed to `user_<id>` rooms of all eligible donors when a request is posted.
  - `donor_responded` → pushed to the requester's room (`user_<requester_id>`) when a donor accepts, withdraws, or is confirmed (and to the donor's room on confirmation).
  - `request_fulfilled` / `request_rejected` / `request_expired` → broadcast globally so closed/expired cards disappear immediately from every donor's board.
  - `notification` → pushed to the target user's room whenever a DB notification is saved.

---

## Screenshot & Manual Verification Checklist

- [ ] **Landing Page (`/`)**: Hero animation, live stats strip, "How it works", interactive compatibility chart, medical disclaimer footer.
- [ ] **Registration (`/register`)**: 2-step wizard (Step 2 shown for Donors only), live `+91 XXXXX XXXXX` preview, password strength meter + eye icon, duplicate email rejection.
- [ ] **Login (`/login`)**: Split layout with `"X lives helped so far"` counter, invalid password message, blocked account rejection.
- [ ] **Real-Time Flow (2 Tabs)**:
  - Tab 1 (Requester on `/my-requests`): Live eligible donor preview count; post an `A+` Chennai request; verify 5 requests/hour rate limit.
  - Tab 2 (Matching Donor on `/board`): Card slides in live with sound chime; phone number hidden until clicking **"I can donate"**, then `tel:` and `wa.me` appear; Tab 1 updates live.
  - Tab 1 clicks **"Confirm Donated"**: donor's `total_donations` increments, `last_donated` updates to today, and the donor becomes ineligible for 90 days on `/profile` and `/board`.
- [ ] **Notifications**: Bell unread badge updates live, dropdown marks single/all notifications as read.
- [ ] **Admin Panel (`/admin`)**: Dashboard KPIs + 3 Chart.js charts (Bar, Doughnut, Line), user block/unblock, request reject/delete, audit log entries, and CSV export.
- [ ] **Responsive & Dark Mode**: Narrow mobile viewport (`~390px`) hamburger menu & single-column cards; dark mode toggle persisted across pages.
