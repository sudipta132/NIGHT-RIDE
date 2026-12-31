import { Schema, MapSchema, ArraySchema, type } from '@colyseus/schema';

export class PlayerSchema extends Schema {
  @type('string') sessionId = '';
  @type('string') name = 'RACER';
  @type('string') carId = 'kuro';
  @type('string') paintHex = '#1e6bff';
  @type('string') paintFinish = 'metallic';
  @type('boolean') ready = false;
  @type('boolean') isHost = false;

  // Compact synchronized racing transform state
  @type('float32') x = 0;
  @type('float32') y = 0;
  @type('float32') z = 0;
  @type('float32') rotY = 0;
  @type('float32') speed = 0;
  @type('float32') steering = 0;
  @type('boolean') overdriveActive = false;
  @type('boolean') braking = false;

  // Race progress
  @type('uint8') lap = 1;
  @type('uint8') checkpoint = 0;
  @type('float32') progress = 0;
  @type('uint8') position = 1;
  @type('boolean') finished = false;
  @type('uint32') finishTimeMs = 0;
  @type('uint32') bestLapMs = 0;
}

export class ResultEntrySchema extends Schema {
  @type('string') sessionId = '';
  @type('string') name = '';
  @type('string') carId = 'kuro';
  @type('string') paintHex = '#1e6bff';
  @type('uint8') position = 1;
  @type('uint32') finishTimeMs = 0;
  @type('uint32') bestLapMs = 0;
  @type('boolean') finished = false;
}

export class RaceState extends Schema {
  @type('string') roomCode = '';
  @type('string') phase = 'lobby'; // lobby | countdown | racing | results
  @type('string') weather = 'clear'; // synchronized weather condition across all clients!
  @type('float32') countdown = 3;
  @type('uint32') raceTimeMs = 0;
  @type('uint8') totalLaps = 3;
  @type({ map: PlayerSchema }) players = new MapSchema<PlayerSchema>();
  @type([ResultEntrySchema]) results = new ArraySchema<ResultEntrySchema>();
}
