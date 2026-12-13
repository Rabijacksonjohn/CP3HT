# Trainee Opportunity Portal

A serverless web portal where administrators publish entry-level job listings and trainees browse, bookmark, and track their application status.

## AWS Services

| Service | Role |
|---|---|
| Amazon S3 | Hosts the static frontend (HTML/CSS/JS) |
| AWS Lambda | All backend logic: auth, jobs CRUD, applications |
| Amazon API Gateway | REST API routing + Lambda Authorizer |
| Amazon DynamoDB | Persistent data storage |

---

## DynamoDB Tables

### 1. `Users`

| Attribute | Type | Role |
|---|---|---|
| `userId` | String (UUID) | **Partition Key** |
| `email` | String | Unique user email |
| `passwordHash` | String | bcrypt hashed password |
| `role` | String | `admin` or `trainee` |
| `name` | String | Display name |

> No GSI required. Email uniqueness is enforced at write time by querying a GSI on `email`.

**GSI:** `EmailIndex` — PK: `email` (for lookup during login/register)

---

### 2. `Jobs`

| Attribute | Type | Role |
|---|---|---|
| `jobId` | String (UUID) | **Partition Key** |
| `title` | String | Job title |
| `description` | String | Full job description |
| `company` | String | Company name |
| `location` | String | Job location |
| `deadline` | String | Application deadline (ISO date) |
| `salaryRange` | String | e.g. "$40,000 – $55,000" |
| `requiredSkills` | String | Comma-separated skills |
| `applicationLink` | String | External application URL |
| `createdAt` | String | ISO timestamp |
| `updatedAt` | String | ISO timestamp |
| `status` | String | `active` or `archived` |

**GSI:** `StatusIndex` — PK: `status` (for listing only active jobs efficiently)

---

### 3. `TraineeApplications`

| Attribute | Type | Role |
|---|---|---|
| `traineeId` | String (UUID) | **Partition Key** (userId of the trainee) |
| `jobId` | String (UUID) | **Sort Key** |
| `status` | String | `Interested`, `Applied`, or `Rejected` |
| `updatedAt` | String | ISO timestamp |

> Composite key (traineeId + jobId) ensures one record per trainee per job.

---

## Project Structure

```
CP3HT/
├── backend/
│   ├── auth/
│   │   ├── handler.js          # POST /auth/register, POST /auth/login
│   │   └── package.json
│   ├── authorizer/
│   │   ├── handler.js          # Lambda Authorizer (JWT validation)
│   │   └── package.json
│   ├── jobs/
│   │   ├── handler.js          # GET|POST /jobs, GET|PUT|DELETE /jobs/{jobId}
│   │   └── package.json
│   └── applications/
│       ├── handler.js          # GET /applications, PUT /applications/{jobId}
│       └── package.json
├── frontend/
│   ├── index.html              # Landing page → redirects to login
│   ├── login.html              # Login form
│   ├── register.html           # Registration form
│   ├── admin-dashboard.html    # Admin: manage job listings
│   ├── job-board.html          # Trainee: browse active jobs
│   ├── my-applications.html    # Trainee: view & update application statuses
│   ├── app.js                  # Shared JS: auth, API calls, routing
│   └── styles.css              # Shared styles
└── README.md
```

---

## API Endpoints

| Method | Path | Auth | Role | Description |
|---|---|---|---|---|
| POST | `/auth/register` | None | Any | Register a new user |
| POST | `/auth/login` | None | Any | Login, receive JWT |
| GET | `/jobs` | None | Any | List all active jobs |
| GET | `/jobs/{jobId}` | None | Any | Get a single job |
| POST | `/jobs` | JWT | Admin | Create a new job |
| PUT | `/jobs/{jobId}` | JWT | Admin | Update a job |
| DELETE | `/jobs/{jobId}` | JWT | Admin | Archive a job |
| GET | `/applications` | JWT | Trainee | List own applications |
| PUT | `/applications/{jobId}` | JWT | Trainee | Upsert application status |

---

## Environment Variables (Lambda)

| Variable | Used By | Description |
|---|---|---|
| `JWT_SECRET` | auth, authorizer | HS256 signing secret |
| `USERS_TABLE` | auth | DynamoDB Users table name |
| `JOBS_TABLE` | jobs | DynamoDB Jobs table name |
| `APPLICATIONS_TABLE` | applications | DynamoDB TraineeApplications table name |
| `AWS_REGION` | all | AWS region (e.g. `us-east-1`) |

---

## Deployment Notes

1. **DynamoDB:** Create all three tables in the AWS Console with the key schemas above. Create the GSIs (`EmailIndex` on Users, `StatusIndex` on Jobs).
2. **Lambda:** Zip each `backend/<function>/` folder (including `node_modules`) and upload to Lambda. Set environment variables per function.
3. **API Gateway:** Create a REST API, wire routes per the table above, attach the Lambda Authorizer to all JWT-protected routes, enable CORS, deploy to stage `dev`.
4. **S3 Frontend:** Create a bucket, enable static website hosting (`index.html` as index document), set a public-read bucket policy, upload all files from `frontend/`.
5. **Update `frontend/app.js`:** Replace `API_BASE_URL` constant with your API Gateway invoke URL (e.g. `https://abc123.execute-api.us-east-1.amazonaws.com/dev`).

---

## Test Flow

```bash
# Register admin
curl -X POST <API_URL>/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@portal.com","password":"Admin123!","name":"Admin User","role":"admin"}'

# Login
curl -X POST <API_URL>/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@portal.com","password":"Admin123!"}'
# → returns { token, role }

# Create a job (use token from login)
curl -X POST <API_URL>/jobs \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"title":"Junior Developer","company":"TechCorp","description":"...","location":"Remote","deadline":"2027-03-01","salaryRange":"$40k-$55k","requiredSkills":"JavaScript, Node.js","applicationLink":"https://techcorp.com/apply"}'

# List jobs (public)
curl <API_URL>/jobs

# Mark job as Interested (trainee token)
curl -X PUT <API_URL>/applications/<jobId> \
  -H "Authorization: Bearer <TRAINEE_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"status":"Interested"}'
```
