# Spec Delta

## Purpose
What the web, iOS and Android apps can rely on from the backend, so that backend work does not hold up app work.

## ADDED Requirements

### Requirement: Written API contract
The system SHALL describe every backend route in `docs/api/contract.md` with its description, request and response, and a test SHALL fail when a route and the document disagree.

#### Scenario: Route missing from the document
- **WHEN** the backend has a route the document does not list
- **THEN** a test fails

#### Scenario: Document lists a route that is gone
- **WHEN** the document lists a route the backend does not have
- **THEN** a test fails

### Requirement: Version one only grows
The backend SHALL keep accepting every documented version 1 request and SHALL ignore request fields it does not know; a change that would break this SHALL use a new path.

#### Scenario: Documented requests still accepted
- **WHEN** each example request in the document is sent to the backend
- **THEN** it is accepted and the reply has only documented fields

#### Scenario: Unknown request fields ignored
- **WHEN** a newer app sends a field the backend does not know
- **THEN** the request is answered as if the field were absent
