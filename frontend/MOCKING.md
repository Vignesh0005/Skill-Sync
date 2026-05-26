## Frontend mock mode (run without backend)

This project can run the frontend **without the backend** by using built‑in mock data for
authentication and core API endpoints. This is useful for UI work, demos, or when the
backend is not available.

### Environment flags

- **`VITE_USE_MOCK_AUTH`**
  - Controls whether auth calls (`/api/auth/signup`, `/api/auth/login`, `/api/auth/me`)
    use mock responses.
  - Implemented in `src/services/auth.js`.
  - **Default behavior**: if not set, it is treated as `"true"` (mock auth ON).

- **`VITE_USE_MOCK_API`**
  - Controls whether other API calls (dashboard, learning path, assessment, profile)
    use mock responses instead of hitting the real backend.
  - Implemented in `src/services/api.js`.
  - **Default behavior**: if not set, it is treated as `"true"` (mock API ON).

### How to run frontend only (mock mode)

1. Ensure you are in the `frontend` folder:

   ```bash
   cd frontend
   ```

2. (Optional) Create a `.env` file to be explicit about mock mode:

   ```bash
   # .env
   VITE_USE_MOCK_AUTH=true
   VITE_USE_MOCK_API=true
   # VITE_API_URL is ignored in mock mode, but you can still set it:
   # VITE_API_URL=http://localhost:8000
   ```

3. Start the dev server:

   ```bash
   npm run dev
   ```

4. In this mode:
   - Login and signup work with **fake tokens and a demo user**.
   - Dashboard, assessment, MCQ test, learning path, and profile pages use
     **static demo data** and do not require the backend to be running.

### How to switch back to real backend

When your backend is available and you want the full, real behavior:

1. In `frontend/.env` (or your environment), set:

   ```bash
   VITE_USE_MOCK_AUTH=false
   VITE_USE_MOCK_API=false
   VITE_API_URL=http://localhost:8000  # or your actual backend URL
   ```

2. Stop and restart the dev server so Vite picks up the new env values:

   ```bash
   npm run dev
   ```

3. Now:
   - Auth flows in `AuthContext` will call the real `/api/auth/...` endpoints.
   - All pages that import `api` (`Dashboard`, `LearningPath`, `Assessment`, `MCQTest`,
     `Profile`, etc.) will send requests to your configured `VITE_API_URL`.

### Where mocks are implemented

- **Auth mocks** (`login`, `signup`, `getCurrentUser`):
  - File: `src/services/auth.js`
  - Controlled by `VITE_USE_MOCK_AUTH`.

- **General API mocks** (dashboard, learning path, assessment, profile):
  - File: `src/services/api.js`
  - Controlled by `VITE_USE_MOCK_API`.
  - Implements mock handlers for:
    - `GET /api/dashboard`
    - `GET /api/learning-path`
    - `POST /api/learning-path/generate`
    - `POST /api/learning-path/adapt`
    - `GET /api/assessment/skills`
    - `GET /api/assessment/questions/:skillName`
    - `POST /api/assessment/submit`
    - `GET /api/profile`
    - `PUT /api/profile`
    - `GET /api/auth/me`

If you add new backend endpoints and want them to work in mock mode, extend
the switch statements in `src/services/api.js` accordingly.

