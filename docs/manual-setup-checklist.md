# Manual Setup Checklist

Complete these steps before starting implementation. Each section must be done in order.

**Estimated Time:** 45-60 minutes

---

## Prerequisites

- [ ] Google account with billing enabled
- [ ] GitHub account
- [ ] Notion account with admin access to your workspace
- [ ] Slack workspace (personal or team)

---

## 1. GCP Project Setup

### 1.1 Create GCP Project

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Click the project dropdown in the top navigation bar (next to "Google Cloud")
3. Click **"New Project"** in the top right of the modal
4. Fill in:
   - **Project name:** `ticket-pipeline` (or your preference)
   - **Organization:** Leave as default or select your org
   - **Location:** Leave as default
5. Click **"Create"**
6. Wait for project creation (10-30 seconds)
7. Click the notification bell, then click **"Select Project"** on the creation notification

**Record this value:**

```
GCP_PROJECT_ID=ticket-pipeline  # or whatever you named it
```

### 1.2 Enable Billing

> Skip if you already have billing enabled on your account.

1. Go to [Billing](https://console.cloud.google.com/billing)
2. Click **"Link a billing account"**
3. If you don't have one:
   - Click **"Create billing account"**
   - Follow prompts to add payment method
4. Select your billing account and click **"Set Account"**

### 1.3 Enable Required APIs

1. Go to [APIs & Services > Library](https://console.cloud.google.com/apis/library)
2. For each API below, search for it, click on it, then click **"Enable"**:

| Console Name                           | Search Term              | API ID                            | Direct Link                                                                             |
| -------------------------------------- | ------------------------ | --------------------------------- | --------------------------------------------------------------------------------------- |
| Cloud SQL                              | `Cloud SQL`              | `sqladmin.googleapis.com`         | [Enable](https://console.cloud.google.com/apis/library/sqladmin.googleapis.com)         |
| Cloud Pub/Sub API                      | `Pub/Sub`                | `pubsub.googleapis.com`           | [Enable](https://console.cloud.google.com/apis/library/pubsub.googleapis.com)           |
| Cloud Run Admin API                    | `Cloud Run`              | `run.googleapis.com`              | [Enable](https://console.cloud.google.com/apis/library/run.googleapis.com)              |
| Secret Manager API                     | `Secret Manager`         | `secretmanager.googleapis.com`    | [Enable](https://console.cloud.google.com/apis/library/secretmanager.googleapis.com)    |
| Cloud Scheduler API                    | `Cloud Scheduler`        | `cloudscheduler.googleapis.com`   | [Enable](https://console.cloud.google.com/apis/library/cloudscheduler.googleapis.com)   |
| Cloud Build API                        | `Cloud Build`            | `cloudbuild.googleapis.com`       | [Enable](https://console.cloud.google.com/apis/library/cloudbuild.googleapis.com)       |
| Artifact Registry API                  | `Artifact Registry`      | `artifactregistry.googleapis.com` | [Enable](https://console.cloud.google.com/apis/library/artifactregistry.googleapis.com) |
| Google Cloud Memorystore for Redis API | `Redis` or `Memorystore` | `redis.googleapis.com`            | [Enable](https://console.cloud.google.com/apis/library/redis.googleapis.com)            |
| Compute Engine API                     | `Compute Engine`         | `compute.googleapis.com`          | [Enable](https://console.cloud.google.com/apis/library/compute.googleapis.com)          |

> **Tip:** Console names may vary slightly. When in doubt, use the direct links above or verify by checking the API ID in the URL after clicking.

**Verification:**

```bash
gcloud services list --enabled --project=YOUR_PROJECT_ID | grep -E "(sqladmin|pubsub|run|secretmanager|cloudscheduler|cloudbuild|artifactregistry|redis|compute)"
```

Expected output should show all 9 APIs.

### 1.4 Create Terraform State Bucket

1. Go to [Cloud Storage](https://console.cloud.google.com/storage/browser)
2. Click **"Create"** (or "Create Bucket")
3. Fill in:
   - **Name:** `ticket-pipeline-tfstate-YOUR_PROJECT_ID` (must be globally unique)
   - Click **"Continue"**
   - **Location type:** Region
   - **Location:** `us-central1` (or your preferred region)
   - Click **"Continue"**
   - **Storage class:** Standard
   - Click **"Continue"**
   - **Access control:** Uniform (default)
   - Click **"Continue"**
   - **Protection:** None (default)
4. Click **"Create"**
5. If prompted about public access prevention, click **"Confirm"**

**Record this value:**

```
TF_STATE_BUCKET=ticket-pipeline-tfstate-YOUR_PROJECT_ID
```

### 1.5 Install and Configure gcloud CLI

> Skip if already installed and authenticated.

**Install:**

```bash
# Ubuntu/Debian
curl https://packages.cloud.google.com/apt/doc/apt-key.gpg | sudo gpg --dearmor -o /usr/share/keyrings/cloud.google.gpg
echo "deb [signed-by=/usr/share/keyrings/cloud.google.gpg] https://packages.cloud.google.com/apt cloud-sdk main" | sudo tee -a /etc/apt/sources.list.d/google-cloud-sdk.list
sudo apt-get update && sudo apt-get install google-cloud-cli
```

**Authenticate:**

```bash
gcloud auth login
gcloud config set project YOUR_PROJECT_ID
gcloud auth application-default login
```

**Verification:**

```bash
gcloud config get-value project
# Should output: YOUR_PROJECT_ID
```

### 1.6 Create Artifact Registry Repository

1. Go to [Artifact Registry](https://console.cloud.google.com/artifacts)
2. Click **"Create Repository"**
3. Fill in:
   - **Name:** `pipeline-workers`
   - **Format:** Docker
   - **Mode:** Standard
   - **Location type:** Region
   - **Region:** `us-central1`
   - **Encryption:** Google-managed
4. Click **"Create"**

**Record this value:**

```
ARTIFACT_REGISTRY=us-central1-docker.pkg.dev/YOUR_PROJECT_ID/pipeline-workers
```

---

## 2. GitHub Personal Access Token

### 2.1 Create Classic PAT

> **Why Classic?** Classic PATs work for any public repo regardless of organization. Fine-grained PATs are scoped to a specific org/owner and less portable.

1. Go to [GitHub Settings > Developer Settings > Personal Access Tokens > Tokens (classic)](https://github.com/settings/tokens)
2. Click **"Generate new token"** > **"Generate new token (classic)"**
3. Fill in:
   - **Note:** `ticket-pipeline-pr-checker`
   - **Expiration:** 90 days (or custom)
4. **Scopes:** Check only:
   - [x] `public_repo` (under the `repo` section) — _read access to public repos_

   > **Note:** If you need access to private repos, check the full `repo` scope instead. This requires more trust but enables private repo PR checking.

5. Click **"Generate token"**
6. **COPY THE TOKEN IMMEDIATELY** - you cannot see it again

**Record this value:**

```
GITHUB_TOKEN=ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

**What this token can do:**

- ✅ Check PR status on any public repo (Comfy-Org, personal, other orgs)
- ✅ Stays with your account if you change jobs
- ❌ Cannot access private repos (unless you selected full `repo` scope)

### 2.2 (Optional) Create GitHub Webhook Secret

If you want webhook-triggered PR checks (recommended for immediate merge detection):

1. Generate a random secret:
   ```bash
   openssl rand -hex 32
   ```
2. Save this for later when configuring the webhook

**Record this value:**

```
GITHUB_WEBHOOK_SECRET=your_generated_hex_string
```

---

## 3. Notion Integration

### 3.1 Create Notion Integration

1. Go to [Notion Integrations](https://www.notion.so/my-integrations)
2. Click **"+ New integration"**
3. Fill in:
   - **Name:** `Ticket Pipeline`
   - **Associated workspace:** Select your workspace
   - **Logo:** (optional)
4. Click **"Submit"**
5. On the next page, you'll see your **Internal Integration Secret**
6. Click **"Show"** then **"Copy"**

**Record this value:**

```
NOTION_API_KEY=secret_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

### 3.2 Configure Integration Capabilities

On the same page, scroll to **Capabilities**:

1. **Content Capabilities:**
   - [x] Read content
   - [x] Update content
   - [x] Insert content
2. **Comment Capabilities:**
   - [x] Read comments (optional)
   - [x] Insert comments (optional)
3. **User Capabilities:**
   - [ ] Read user information (not needed)

4. Click **"Save changes"**

### 3.3 Share Databases with Integration

For each Notion database you want the pipeline to update:

1. Open the database in Notion
2. Click **"..."** (three dots) in the top right
3. Click **"Connections"** (or scroll down to find "Add connections")
4. Search for **"Ticket Pipeline"** (your integration name)
5. Click on it to add the connection
6. Click **"Confirm"** in the dialog

> **Important:** You must do this for every database the pipeline will update. At minimum, share your main tickets database.

### 3.4 Get Database ID (for testing)

1. Open your tickets database in Notion
2. Look at the URL, it will look like:
   ```
   https://www.notion.so/yourworkspace/abc123def456...?v=...
   ```
3. The database ID is the long string after the workspace name and before `?v=`

**Record this value (for testing):**

```
TEST_NOTION_DATABASE_ID=abc123def456...
```

### 3.5 Verify Notion Status Property

Ensure your database has a **Status** property with these options:

- `Not Started`
- `In Progress`
- `In Review`
- `Done`

If your status property has different names, note them:

```
NOTION_STATUS_NOT_STARTED=Not Started
NOTION_STATUS_IN_PROGRESS=In Progress
NOTION_STATUS_IN_REVIEW=In Review
NOTION_STATUS_DONE=Done
```

---

## 4. Slack Incoming Webhook

### 4.1 Create Slack App

1. Go to [Slack API Apps](https://api.slack.com/apps)
2. Click **"Create New App"**
3. Select **"From scratch"**
4. Fill in:
   - **App Name:** `Pipeline Alerts`
   - **Workspace:** Select your personal/team workspace
5. Click **"Create App"**

### 4.2 Enable Incoming Webhooks

1. In the left sidebar, click **"Incoming Webhooks"**
2. Toggle **"Activate Incoming Webhooks"** to **On**
3. Click **"Add New Webhook to Workspace"** at the bottom
4. Select a channel for alerts (e.g., `#pipeline-alerts` or create a new channel)
5. Click **"Allow"**
6. Copy the **Webhook URL** that appears

**Record this value:**

```
SLACK_WEBHOOK_URL=https://hooks.slack.com/services/YOUR/WEBHOOK/URL
```

### 4.3 Test Webhook

```bash
curl -X POST -H 'Content-type: application/json' \
  --data '{"text":"✅ Pipeline webhook test successful!"}' \
  YOUR_SLACK_WEBHOOK_URL
```

You should see the message appear in your Slack channel.

---

## 5. Grafana Cloud Setup

### 5.1 Create Grafana Cloud Account

1. Go to [Grafana Cloud](https://grafana.com/products/cloud/)
2. Click **"Create free account"**
3. Sign up with:
   - Email, or
   - Google account, or
   - GitHub account
4. Complete the signup flow
5. You'll land on the Grafana Cloud portal

### 5.2 Note Your Stack URL

After signup, you'll have a Grafana stack with a URL like:

```
https://yourname.grafana.net/
```

Find this by:

1. Looking at the URL in your browser after login, OR
2. Clicking on your stack name in the Grafana Cloud portal

**Record this value:**

```
GRAFANA_URL=https://yourname.grafana.net/
```

### 5.3 Prometheus Credentials (Deferred)

> **Skip for now.** Prometheus remote write credentials are only needed when we configure Cloud Run metrics export in WS-10 (Observability workstream). The Grafana Cloud UI for this changes frequently, so we'll handle it during implementation when we know exactly what integration method to use.

---

## 6. Local Environment Setup

### 6.1 Create Secrets File

Create the secrets file (this is gitignored):

```bash
cat > ~/repos/ticket-to-pr-pipeline/.env.secrets << 'EOF'
# =============================================================================
# GCP Configuration
# =============================================================================
GCP_PROJECT_ID=your-project-id
GCP_REGION=us-central1
TF_STATE_BUCKET=ticket-pipeline-tfstate-your-project-id
ARTIFACT_REGISTRY=us-central1-docker.pkg.dev/your-project-id/pipeline-workers

# =============================================================================
# External API Keys
# =============================================================================
GITHUB_TOKEN=github_pat_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
GITHUB_WEBHOOK_SECRET=your_webhook_secret_hex

NOTION_API_KEY=secret_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx

SLACK_WEBHOOK_URL=https://hooks.slack.com/services/YOUR/WEBHOOK/URL

# =============================================================================
# Grafana Cloud
# =============================================================================
GRAFANA_URL=https://yourname.grafana.net/
# Prometheus credentials will be added during WS-10 (Observability)

# =============================================================================
# Local Development Overrides
# =============================================================================
# These are used for local development only
DATABASE_URL=postgres://pipeline:devpassword@localhost:5432/pipeline
REDIS_URL=redis://localhost:6379
PUBSUB_EMULATOR_HOST=localhost:8085
PIPELINE_API_KEY=dev-api-key-12345
VM_ID=local-dev

# =============================================================================
# Notion Database Configuration (for testing)
# =============================================================================
TEST_NOTION_DATABASE_ID=your_database_id
NOTION_STATUS_NOT_STARTED=Not Started
NOTION_STATUS_IN_PROGRESS=In Progress
NOTION_STATUS_IN_REVIEW=In Review
NOTION_STATUS_DONE=Done
EOF
```

### 6.2 Verify .gitignore

Ensure the secrets file is gitignored:

```bash
grep -q ".env.secrets" ~/repos/ticket-to-pr-pipeline/.gitignore || echo ".env.secrets" >> ~/repos/ticket-to-pr-pipeline/.gitignore
```

### 6.3 Install Additional CLI Tools

**Terraform:**

```bash
# Add HashiCorp GPG key and repo
wget -O- https://apt.releases.hashicorp.com/gpg | sudo gpg --dearmor -o /usr/share/keyrings/hashicorp-archive-keyring.gpg
echo "deb [signed-by=/usr/share/keyrings/hashicorp-archive-keyring.gpg] https://apt.releases.hashicorp.com $(lsb_release -cs) main" | sudo tee /etc/apt/sources.list.d/hashicorp.list
sudo apt update && sudo apt install terraform
```

**dbmate:**

```bash
sudo curl -fsSL -o /usr/local/bin/dbmate https://github.com/amacneil/dbmate/releases/latest/download/dbmate-linux-amd64
sudo chmod +x /usr/local/bin/dbmate
```

**Verification:**

```bash
terraform --version
dbmate --version
```

---

## 7. Nx Monorepo Setup

### 7.1 Install Nx Globally

```bash
npm install -g nx@latest
```

### 7.2 Verify Node Version

```bash
source ~/.nvm/nvm.sh && nvm use 24
node --version  # Should be v24.x
```

---

## 8. Final Verification Checklist

Run through this checklist to ensure everything is set up:

### GCP

- [ ] `gcloud config get-value project` returns your project ID
- [ ] All 9 APIs are enabled (check with `gcloud services list --enabled`)
- [ ] Terraform state bucket exists in Cloud Storage
- [ ] Artifact Registry repository `pipeline-workers` exists

### GitHub

- [ ] PAT is saved to `.env.secrets`
- [ ] PAT has `Pull requests: Read` and `Contents: Read` permissions
- [ ] (Optional) Webhook secret is generated and saved

### Notion

- [ ] Integration is created and API key saved
- [ ] Integration has read/update/insert content capabilities
- [ ] At least one database is shared with the integration
- [ ] Status property exists with correct values

### Slack

- [ ] Webhook URL is saved to `.env.secrets`
- [ ] Test message was received in Slack channel

### Grafana

- [ ] Account created
- [ ] Prometheus credentials saved

### Local Tools

- [ ] `gcloud` CLI installed and authenticated
- [ ] `terraform` installed
- [ ] `dbmate` installed
- [ ] `nx` installed globally
- [ ] Node 24 available via nvm
- [ ] `.env.secrets` file created with all values filled in
- [ ] `.env.secrets` is in `.gitignore`

---

## 9. Populate Secrets in GCP Secret Manager

After Terraform creates the Secret Manager secrets, you'll need to manually add the secret values:

```bash
# Load your secrets
source ~/repos/ticket-to-pr-pipeline/.env.secrets

# Add GitHub token
echo -n "$GITHUB_TOKEN" | gcloud secrets versions add github-token --data-file=- --project=$GCP_PROJECT_ID

# Add Notion API key
echo -n "$NOTION_API_KEY" | gcloud secrets versions add notion-api-key --data-file=- --project=$GCP_PROJECT_ID

# Add Slack webhook URL
echo -n "$SLACK_WEBHOOK_URL" | gcloud secrets versions add slack-webhook-url --data-file=- --project=$GCP_PROJECT_ID

# Note: database-url and pipeline-api-key are auto-generated by Terraform
```

> **This step happens AFTER running Terraform for the first time**, which creates the empty secrets.

---

## Quick Reference Card

After completing setup, here are your key values:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                          PIPELINE CONFIGURATION                             │
├─────────────────────────────────────────────────────────────────────────────┤
│ GCP Project:         YOUR_PROJECT_ID                                        │
│ GCP Region:          us-central1                                            │
│ TF State Bucket:     ticket-pipeline-tfstate-YOUR_PROJECT_ID                │
│ Artifact Registry:   us-central1-docker.pkg.dev/YOUR_PROJECT_ID/pipeline-workers │
├─────────────────────────────────────────────────────────────────────────────┤
│ Local Dev Database:  postgres://pipeline:devpassword@localhost:5432/pipeline│
│ Local Dev Redis:     redis://localhost:6379                                 │
│ Local Pub/Sub:       localhost:8085                                         │
├─────────────────────────────────────────────────────────────────────────────┤
│ Secrets File:        ~/repos/ticket-to-pr-pipeline/.env.secrets             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Troubleshooting

### "Permission denied" when enabling APIs

- Ensure you have Owner or Editor role on the project
- Go to IAM & Admin > IAM and check your role

### gcloud auth issues

```bash
gcloud auth revoke --all
gcloud auth login
gcloud auth application-default login
```

### Notion integration not appearing in database sharing

- Make sure you're in the same workspace as the integration
- Try refreshing the page
- Check integration is set to "Internal integration"

### Slack webhook test fails

- Check the URL is correct (starts with `https://hooks.slack.com/services/YOUR/WEBHOOK/URL`)
- Ensure the app is installed to your workspace
- Check the channel still exists

---

## 7. Firebase Hosting Setup (Dashboard)

### 7.1 Add Firebase to Your Existing GCP Project

> **Important:** You're adding Firebase to your _existing_ GCP project, not creating a new project.

1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Click **"Create a project"** (or **"Add project"** if you've used Firebase before)
3. **Step 1 - Enter project name:**
   - In the text field, start typing your GCP project ID: `ticket-pipeline-486202`
   - A dropdown will appear showing **"Add Firebase to 'ticket-pipeline-486202'"**
   - Click on that option to select your existing GCP project
   - If you don't see it, make sure you're logged into the same Google account that owns the GCP project
4. Click **"Continue"**
5. **Step 2 - Google Analytics:**
   - Toggle OFF "Enable Google Analytics for this project" (we don't need it)
   - Or leave it on if you want analytics
6. Click **"Create project"** (or **"Add Firebase"**)
7. Wait 30-60 seconds for Firebase to be added
8. Click **"Continue"** when done

**Verification:** You should now see the Firebase project overview page with your project name.

### 7.2 Enable Firebase Hosting

1. In the Firebase Console left sidebar, click **"Build"** to expand it
2. Click **"Hosting"**
3. Click **"Get started"**
4. **Step 1 - Set up Firebase Hosting:**
   - Skip the CLI installation instructions (we use GitHub Actions)
   - Click **"Next"**
5. **Step 2 - Deploy to Firebase Hosting:**
   - Skip the deploy instructions
   - Click **"Next"**
6. **Step 3 - Firebase Console:**
   - Click **"Continue to console"**

**Your dashboard URL will be:** `https://ticket-pipeline-dashboard.web.app`

### 7.3 Create Firebase Service Account for GitHub Actions

1. Go to [GCP Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts?project=ticket-pipeline-486202)
   - Make sure your project is selected in the top dropdown
2. Click **"+ CREATE SERVICE ACCOUNT"** at the top
3. **Step 1 - Service account details:**
   - **Service account name:** `github-firebase-deploy`
   - **Service account ID:** (auto-filled as `github-firebase-deploy`)
   - **Description:** `Service account for GitHub Actions to deploy Firebase Hosting`
4. Click **"CREATE AND CONTINUE"**
5. **Step 2 - Grant access:**
   - Click **"Select a role"** dropdown
   - Search for and select: **"Firebase Hosting Admin"**
   - Click **"+ ADD ANOTHER ROLE"**
   - Search for and select: **"Service Account User"**
6. Click **"CONTINUE"**
7. **Step 3 - Grant users access:**
   - Skip this section (leave empty)
8. Click **"DONE"**

### 7.4 Create and Download Service Account Key

1. In the Service Accounts list, find **"github-firebase-deploy"**
2. Click on the service account email (e.g., `github-firebase-deploy@ticket-pipeline-486202.iam.gserviceaccount.com`)
3. Click the **"KEYS"** tab at the top
4. Click **"ADD KEY"** → **"Create new key"**
5. Select **"JSON"** format
6. Click **"CREATE"**
7. A JSON file will download automatically - **save this securely!**

### 7.5 Add Service Account to GitHub Secrets

1. Go to your GitHub repository: https://github.com/christian-byrne/ticket-to-pr-pipeline
2. Click **"Settings"** tab (you need admin access)
3. In left sidebar, click **"Secrets and variables"** → **"Actions"**
4. Click **"New repository secret"**
5. Fill in:
   - **Name:** `FIREBASE_SERVICE_ACCOUNT`
   - **Secret:** Open the downloaded JSON file in a text editor, copy the **entire contents**, and paste here
6. Click **"Add secret"**

### 7.6 Deploy Dashboard

The dashboard will auto-deploy on pushes to `main` that modify `apps/dashboard/`.

**To manually trigger a deploy:**

1. Go to your repo's **"Actions"** tab
2. Click **"Deploy Dashboard"** in the left sidebar
3. Click **"Run workflow"** dropdown on the right
4. Click the green **"Run workflow"** button

**To verify deployment:**

1. Go to [Firebase Hosting Console](https://console.firebase.google.com/project/ticket-pipeline-486202/hosting/sites)
2. You should see your deployment with a green checkmark
3. Click the URL to view your dashboard: `https://ticket-pipeline-dashboard.web.app`

---

## Next Steps

Once all checkboxes are complete, you're ready to start implementation:

1. Update the `.env.secrets` file with all your actual values
2. Run the verification commands to confirm everything works
3. Proceed to WS-1 (Infrastructure) in the implementation plan
