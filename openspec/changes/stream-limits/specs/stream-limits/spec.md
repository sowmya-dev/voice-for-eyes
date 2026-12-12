## ADDED Requirements

### Requirement: One message cannot exhaust the server
The server SHALL refuse a message on the speech stream over 128 KB without holding it.

#### Scenario: Oversized message
- **WHEN** a client sends a message over 128 KB
- **THEN** the stream is closed with code 1009
