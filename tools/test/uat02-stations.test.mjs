import assert from 'node:assert/strict';
import test from 'node:test';
import { stations } from '../../apps/backend/dist/src/modules/production/index.js';
import {
  planningRoute,
  productionStations,
} from '../../apps/backend/dist/src/operator/production.js';
import { stationAccounts } from '../demo/database.mjs';

const approved = [
  'HEAVY_ROLL_OPENER',
  'LIGHT_ROLL_HOT',
  'LIGHT_ROLL_COLD_GALVANIZED',
  'GUILLOTINE_6M',
  'GUILLOTINE_3M',
  'GUILLOTINE_2M',
  'GUILLOTINE_1M',
  'ANGLE_SHEAR',
  'PUNCH',
  'PLASMA',
];

test('approved physical station vocabulary is consistent across production and planning', () => {
  assert.deepEqual(stations, approved);
  assert.deepEqual(productionStations, approved);
  for (const station of approved) assert.equal(planningRoute([station])[0].station, station);
  assert.throws(() => planningRoute([]), /Invalid route/u);
  assert.throws(() => planningRoute(['NOT_A_STATION']), /Invalid route/u);
  assert.throws(() => planningRoute(Array(17).fill('PUNCH')), /Invalid route/u);
});

test('synthetic personal demo assignments refer to approved stations', () => {
  assert.deepEqual(stationAccounts, {
    'demo.punch': 'PUNCH',
    'demo.guillotine': 'GUILLOTINE_1M',
    'demo.angle': 'ANGLE_SHEAR',
  });
  for (const station of Object.values(stationAccounts)) assert.ok(approved.includes(station));
});
