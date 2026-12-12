## ADDED Requirements

### Requirement: Background noise can be filtered
When the setting is on, the server SHALL filter the speech before sending it to be recognised, and SHALL otherwise send it as it came. Voice matching SHALL use the unfiltered audio, and a filter that fails SHALL not stop speech.

#### Scenario: Off by default
- **WHEN** the setting is not set
- **THEN** the audio is sent unchanged

#### Scenario: On
- **WHEN** the setting is on
- **THEN** the filtered audio is what is sent

#### Scenario: Matching unaffected
- **WHEN** the filter is on and voices are labelled
- **THEN** labelling uses the audio as it came

#### Scenario: Filter fails
- **WHEN** the filter raises an error or has no model
- **THEN** the audio is sent as it came

#### Scenario: Documented
- **WHEN** someone reads the example settings
- **THEN** the setting and the need to compare first are described

### Requirement: The filter can be compared first
The repository SHALL have a script that transcribes a recording with and without the filter.

#### Scenario: Side by side
- **WHEN** the script is run on a recording
- **THEN** it prints both transcripts
