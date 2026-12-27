import { RequestMethod, type INestApplication } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { roleSchema } from '@freightos/contracts';
import { PERMISSION, permits, type Permission } from '../src/authorization';
import { prefix } from '../src/app';

// Snapshot only the declared entry policy. Object and property checks need separate tests.
export function authorizationMatrix(app: INestApplication) {
  const rows = new Set<string>();
  const roles = roleSchema.options;
  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype;
      if (!controller) continue;
      const prototype = controller.prototype;
      for (const action of Object.getOwnPropertyNames(prototype)) {
        const handler = Object.getOwnPropertyDescriptor(prototype, action)?.value;
        if (typeof handler !== 'function') continue;
        const method: RequestMethod | undefined = Reflect.getMetadata(METHOD_METADATA, handler);
        if (method === undefined) continue;
        const guards: { name: string }[] = [controller, handler].flatMap(target =>
          Reflect.getMetadata(GUARDS_METADATA, target) ?? []);
        const permission: Permission | undefined = Reflect.getMetadata(PERMISSION, handler);
        if (permission && !guards.some(g => g.name === 'OrganizationGuard')) {
          throw new Error('Missing organization guard on ' + action);
        }
        const paths = (target: object): string[] => [Reflect.getMetadata(PATH_METADATA, target) ?? ''].flat();
        for (const base of paths(controller)) for (const path of paths(handler)) {
          const route = '/' + [prefix, base, path].join('/').split('/').filter(Boolean).join('/');
          const row = [RequestMethod[method], route, controller.name + '.' + action,
            guards.map(g => g.name).join('+') || 'handler', permission ?? 'custom',
            permission ? 'live-membership' : 'review-handler',
            ...roles.map(role => permission ? (permits(role, permission) ? 'allow' : 'deny') : 'custom')];
          rows.add(row.join('\t'));
        }
      }
    }
  }
  if (!rows.size) throw new Error('Empty controller inventory');
  return [['method', 'path', 'action', 'guards', 'permission', 'tenant', ...roles].join('\t'),
    ...Array.from(rows).sort()].join('\n') + '\n';
}
