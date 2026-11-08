import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { get, ref, remove, set, type Database } from 'firebase/database';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const ROOM_ID = 'room-test';

const [EMULATOR_HOST, EMULATOR_PORT] = (
  process.env.FIREBASE_DATABASE_EMULATOR_HOST ?? '127.0.0.1:9000'
).split(':');

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-pc3-poker',
    database: {
      host: EMULATOR_HOST,
      port: Number(EMULATOR_PORT),
      rules: readFileSync(resolve(process.cwd(), 'database.rules.json'), 'utf8'),
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearDatabase();
});

function ownerDb(): Database {
  return testEnv.authenticatedContext('owner').database();
}

function guestDb(): Database {
  return testEnv.authenticatedContext('guest').database();
}

function anonDb(): Database {
  return testEnv.unauthenticatedContext().database();
}

function roomPath(suffix = ''): string {
  return `rooms/${ROOM_ID}${suffix ? `/${suffix}` : ''}`;
}

function roomRef(db: Database, suffix = '') {
  return ref(db, roomPath(suffix));
}

function presence(name: string, joinedAt = 1) {
  return { name, role: 'VOTER' as const, joinedAt };
}

function validRoom(creator = 'owner') {
  return {
    metadata: {
      title: 'Sprint 42',
      createdAt: 1_700_000_000_000,
      isRevealed: false,
      ownerId: creator,
      hostId: creator,
    },
    participants: {
      [creator]: presence(creator === 'owner' ? 'Owner' : 'Guest', 1),
    },
    votes: {},
  };
}

async function seedRoom(): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await set(roomRef(context.database()), {
      metadata: {
        title: 'Sprint 42',
        createdAt: 1_700_000_000_000,
        isRevealed: false,
        ownerId: 'owner',
        hostId: 'owner',
      },
      participants: {
        owner: presence('Owner', 1),
        guest: presence('Guest', 2),
      },
      votes: {},
    });
  });
}

async function setHostId(hostId: string | null): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await set(roomRef(context.database(), 'metadata/hostId'), hostId);
  });
}

describe('rooms rules', () => {
  describe('reads and creation', () => {
    it('lets an authenticated user create a valid room', async () => {
      await assertSucceeds(set(roomRef(ownerDb()), validRoom()));
    });

    it('rejects room creation by an anonymous user', async () => {
      await assertFails(set(roomRef(anonDb()), validRoom()));
    });

    it('rejects creation with a forged ownerId', async () => {
      await assertFails(
        set(roomRef(guestDb()), {
          ...validRoom('guest'),
          metadata: { ...validRoom('guest').metadata, ownerId: 'owner' },
        }),
      );
    });

    it('lets an authenticated participant read an existing room', async () => {
      await seedRoom();
      await assertSucceeds(get(roomRef(guestDb())));
    });

    it('blocks anonymous reads', async () => {
      await seedRoom();
      await assertFails(get(roomRef(anonDb())));
    });
  });

  describe('participants', () => {
    it('lets a participant write their own presence', async () => {
      await seedRoom();
      await assertSucceeds(
        set(roomRef(guestDb(), 'participants/guest'), presence('Guest', 5)),
      );
    });

    it('blocks writing another participant presence', async () => {
      await seedRoom();
      await assertFails(
        set(roomRef(guestDb(), 'participants/owner'), presence('Hacked', 5)),
      );
    });

    it('rejects names longer than 40 characters', async () => {
      await seedRoom();
      await assertFails(
        set(roomRef(guestDb(), 'participants/guest'), {
          name: 'x'.repeat(41),
          role: 'VOTER',
          joinedAt: 5,
        }),
      );
    });

    it('lets a participant delete their own presence', async () => {
      await seedRoom();
      await assertSucceeds(remove(roomRef(guestDb(), 'participants/guest')));
    });
  });

  describe('votes', () => {
    it('lets a participant cast a valid vote', async () => {
      await seedRoom();
      await assertSucceeds(set(roomRef(guestDb(), 'votes/guest'), '8'));
    });

    it('rejects an invalid vote value', async () => {
      await seedRoom();
      await assertFails(set(roomRef(guestDb(), 'votes/guest'), '4'));
    });

    it('blocks voting for another participant', async () => {
      await seedRoom();
      await assertFails(set(roomRef(guestDb(), 'votes/owner'), '5'));
    });

    it('keeps the own vote when presence is removed and re-added on reload', async () => {
      await seedRoom();
      const db = guestDb();

      await assertSucceeds(set(roomRef(db, 'votes/guest'), '5'));
      await assertSucceeds(remove(roomRef(db, 'participants/guest')));
      await assertSucceeds(set(roomRef(db, 'participants/guest'), presence('Guest', 9)));

      const vote = await get(roomRef(db, 'votes/guest'));
      expect(vote.val()).toBe('5');
    });
  });

  describe('host actions', () => {
    it('only the host can reveal the round', async () => {
      await seedRoom();
      await assertFails(set(roomRef(guestDb(), 'metadata/isRevealed'), true));
      await assertSucceeds(set(roomRef(ownerDb(), 'metadata/isRevealed'), true));
    });

    it('only the host can start and cancel the timer', async () => {
      await seedRoom();
      const endsAt = Date.now() + 30_000;

      await assertFails(set(roomRef(guestDb(), 'metadata/timerEndsAt'), endsAt));
      await assertSucceeds(set(roomRef(ownerDb(), 'metadata/timerEndsAt'), endsAt));
      await assertFails(set(roomRef(guestDb(), 'metadata/timerEndsAt'), null));
      await assertSucceeds(set(roomRef(ownerDb(), 'metadata/timerEndsAt'), null));
    });

    it('lets any participant complete an expired timer', async () => {
      await seedRoom();
      await assertSucceeds(
        set(roomRef(ownerDb(), 'metadata/timerEndsAt'), Date.now() - 5_000),
      );
      await assertSucceeds(set(roomRef(guestDb(), 'metadata/isRevealed'), true));
      await assertSucceeds(set(roomRef(guestDb(), 'metadata/timerEndsAt'), null));
    });

    it('rejects completing a timer that has not expired yet', async () => {
      await seedRoom();
      await assertSucceeds(
        set(roomRef(ownerDb(), 'metadata/timerEndsAt'), Date.now() + 30_000),
      );
      await assertFails(set(roomRef(guestDb(), 'metadata/isRevealed'), true));
    });

    it('only the host can clear every vote on reset', async () => {
      await seedRoom();
      await assertSucceeds(
        set(roomRef(ownerDb(), 'votes'), { owner: '5', guest: '8' }),
      );
      await assertFails(set(roomRef(guestDb(), 'votes'), null));
      await assertSucceeds(set(roomRef(ownerDb(), 'votes'), null));
    });
  });

  describe('host transfers', () => {
    it('lets the host hand over to a present participant', async () => {
      await seedRoom();
      await assertSucceeds(set(roomRef(ownerDb(), 'metadata/hostId'), 'guest'));
    });

    it('rejects handing the host to an absent participant', async () => {
      await seedRoom();
      await assertFails(set(roomRef(ownerDb(), 'metadata/hostId'), 'ghost'));
    });

    it('blocks host hijacking while the host is present', async () => {
      await seedRoom();
      await assertFails(set(roomRef(guestDb(), 'metadata/hostId'), 'guest'));
    });

    it('lets a participant claim host when the current host is gone', async () => {
      await seedRoom();
      await setHostId('ghost');
      await assertSucceeds(set(roomRef(guestDb(), 'metadata/hostId'), 'guest'));
    });

    it('lets the owner reclaim the host while present', async () => {
      await seedRoom();
      await setHostId('guest');
      await assertSucceeds(set(roomRef(ownerDb(), 'metadata/hostId'), 'owner'));
    });
  });
});
