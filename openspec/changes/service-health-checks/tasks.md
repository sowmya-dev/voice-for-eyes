# Tasks

One task per requirement. Spikes and review gates are in `design.md`, not here.

## 1. service-health-checks

- [x] 1.1 [Requirement: Service health checks] Check Roboflow, Google Cloud Vision and Sarvam in a background task at start-up and log each result, with tests and one live check. Verify: "Start-up not blocked", "Checked once at start", "Key not set", "Service working", "Service down", "No key in the log".
- [x] 1.2 [Requirement: Health check settings] Read HEALTH_CHECK_POLICY and HEALTH_CHECK_TIMEOUT_S, listed in .env and .env.example, with tests. Verify: "Keys-only policy", "Checks off", "Invalid setting".
- [x] 1.3 [Requirement: App follows service health] Report health in /api/status, treat a down service as not set up, and list each service in Settings, with tests. Verify: "Status reports health", "Cloud Vision down", "Roboflow down", "Sarvam down", "Not checked yet", "Health in Settings".
