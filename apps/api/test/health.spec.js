"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const testing_1 = require("@nestjs/testing");
const health_controller_1 = require("../src/modules/health/health.controller");
const infrastructure_module_1 = require("../src/common/infrastructure.module");
describe('HealthController', () => {
    it('returns ok for liveness and ready when Postgres + Redis respond', async () => {
        const moduleRef = await testing_1.Test.createTestingModule({
            controllers: [health_controller_1.HealthController],
            providers: [
                {
                    provide: infrastructure_module_1.PG_POOL,
                    useValue: { query: jest.fn().mockResolvedValue({ rows: [{ '?column?': 1 }] }) },
                },
                {
                    provide: infrastructure_module_1.REDIS_CLIENT,
                    useValue: { ping: jest.fn().mockResolvedValue('PONG') },
                },
            ],
        }).compile();
        const controller = moduleRef.get(health_controller_1.HealthController);
        expect(controller.health()).toEqual({ status: 'ok', service: 'aiem-api' });
        await expect(controller.ready()).resolves.toEqual({
            status: 'ready',
            postgres: 'ok',
            redis: 'ok',
        });
    });
});
//# sourceMappingURL=health.spec.js.map