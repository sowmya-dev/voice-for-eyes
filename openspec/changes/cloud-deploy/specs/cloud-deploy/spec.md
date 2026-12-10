# Spec Delta

## Purpose
How the app is run on a public server, and who can reach it.

## ADDED Requirements

### Requirement: Reached only over HTTPS
The cloud server SHALL serve the app and the API over HTTPS with a certificate browsers and phones accept, SHALL redirect plain HTTP to it, and SHALL accept no other connection from the internet except administration through Google's tunnel.

#### Scenario: Secure address
- **WHEN** the server's address is opened over HTTPS on a phone
- **THEN** the page loads with no certificate warning and the camera and microphone can be used

#### Scenario: Plain HTTP
- **WHEN** the address is opened over HTTP
- **THEN** it is redirected to HTTPS

#### Scenario: Other ports closed
- **WHEN** the app or backend port of the server is called from the internet
- **THEN** there is no answer

### Requirement: Only holders of the token or password get in
The cloud server SHALL answer a request or open a speech stream only with the app token in `Authorization: Bearer`, or the browser password, remembered afterwards in a cookie. It SHALL NOT start when the token or the password is not set.

#### Scenario: Nothing without them
- **WHEN** any page, route or the speech stream is asked for with no token, password or cookie
- **THEN** it is refused and no service key is used

#### Scenario: App with the token
- **WHEN** a request or speech stream carries the token
- **THEN** it is answered

#### Scenario: Browser with the password
- **WHEN** a person enters the password once and uses voice input
- **THEN** the pages, the API and the speech stream work without asking again

#### Scenario: Secrets missing
- **WHEN** the token or password is not set on the server
- **THEN** the gate does not start

### Requirement: Speech stream without a browser
The speech stream SHALL accept a client that sends no `Origin` header, and SHALL still refuse one whose `Origin` is another site.

#### Scenario: App stream
- **WHEN** a client with no `Origin` opens the speech stream
- **THEN** it is accepted

#### Scenario: Other website
- **WHEN** a client whose `Origin` is another site opens the speech stream
- **THEN** it is refused

### Requirement: Runs from a released version
The cloud server SHALL run the images of one release, with the service keys only in its own `.env`, and SHALL start the app again after a restart.

#### Scenario: Known version
- **WHEN** the server is asked what it runs
- **THEN** the images carry the commit of one release

#### Scenario: Restart
- **WHEN** the server is restarted
- **THEN** the app answers again with nobody signing in

#### Scenario: Keys stay on the server
- **WHEN** the repository, the images and the replies to a client are searched for the keys
- **THEN** none is found

### Requirement: Logs limited in size
The cloud server SHALL keep no more than a fixed amount of container logs, dropping the oldest, because they hold what people said and the text of their labels.

#### Scenario: Oldest dropped
- **WHEN** a container has logged more than the limit
- **THEN** the oldest lines are gone and the total stays under the limit
