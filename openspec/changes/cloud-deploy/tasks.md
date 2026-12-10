# Tasks

Prerequisites, not tasks: a Google Cloud project with billing, `gcloud auth login`, and a yes before the VM is created and before the keys are copied to it.

## 1. Code and configuration
- [x] 1.1 [Requirement: Speech stream without a browser] Change the origin check of `/ws/stt` and the contract, with tests. Verify: "App stream", "Other website".
- [x] 1.2 [Requirement: Only holders of the token or password get in] Add the `Caddyfile` gate, with a test that runs Caddy locally. Verify: "Nothing without them", "App with the token", "Browser with the password", "Secrets missing".
- [x] 1.3 [Requirement: Logs limited in size] Add the log limit to `docker-compose.cloud.yml`. Verify: "Oldest dropped".

## 2. Server
- [ ] 2.1 [Requirement: Runs from a released version] Create the VM, install Docker, and run the release with its own `.env`. Verify: "Known version", "Restart", "Keys stay on the server".
- [ ] 2.2 [Requirement: Reached only over HTTPS] Fixed address, firewall and certificate. Verify: "Secure address", "Plain HTTP", "Other ports closed".
