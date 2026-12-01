/**
 * Seed script — carga datos de demo para TaskFlow.
 *
 * Crea:
 *   - 15 usuarios demo, con correos @taskflow.dev (owner + 14 miembros)
 *   - 6 proyectos con tareas en todos los estados
 *   - Etiquetas, comentarios con hilos reales
 *
 * Uso:
 *   npm run seed -- --reset-demo
 *
 * Reemplaza solo los datos demo: borra los usuarios @taskflow.dev y los proyectos de los que son dueños, y no
 * toca ningún otro usuario ni proyecto. Se niega a correr con NODE_ENV=production. Todos los usuarios demo
 * tienen la contraseña SEED_PASSWORD o, si no está definida, una aleatoria que se muestra al final.
 */

import 'dotenv/config';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Prisma, PrismaClient, TaskStatus, TaskPriority, Role } from '@prisma/client';

const prisma = new PrismaClient();
const DEMO_DOMAIN = '@taskflow.dev';
const RESET_FLAG = '--reset-demo';
const DEMO_PASSWORD = process.env.SEED_PASSWORD?.trim() || crypto.randomBytes(9).toString('base64url');

function slug(name: string) {
  return name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') + '-' + Math.random().toString(36).slice(2, 6);
}
async function hash(pw: string) { return bcrypt.hash(pw, 10); }

type TaskInput = {
  title: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  position: number;
  assigneeIds?: string[];
  dueDate?: Date;
  labelIds?: string[];
};

async function createTasks(tasks: TaskInput[], projectId: string, creatorId: string) {
  for (const t of tasks) {
    const task = await prisma.task.create({
      data: {
        title: t.title, description: t.description,
        status: t.status, priority: t.priority,
        position: t.position, dueDate: t.dueDate,
        projectId, creatorId,
        ...(t.assigneeIds?.length && {
          assignees: { create: t.assigneeIds.map((userId) => ({ userId })) },
        }),
      },
    });
    if (t.labelIds?.length) {
      await prisma.taskLabel.createMany({
        data: t.labelIds.map((labelId) => ({ taskId: task.id, labelId })),
      });
    }
  }
  return tasks.length;
}

// ─── main ────────────────────────────────────────────────────────────────────

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('❌  El seed no corre con NODE_ENV=production: borra y crea cuentas.');
    process.exitCode = 1;
    return;
  }
  if (!process.argv.includes(RESET_FLAG)) {
    console.error(`El seed reemplaza los datos demo: borra los usuarios ${DEMO_DOMAIN} y los proyectos de los que son dueños.`);
    console.error(`Para confirmarlo: npm run seed -- ${RESET_FLAG}`);
    process.exitCode = 1;
    return;
  }

  console.log('🌱  Iniciando seed...\n');

  // ── 1. Quitar los datos demo anteriores ───────────────────────────────────
  // Solo los usuarios demo y los proyectos de los que son dueños; sus tareas, comentarios, etiquetas y
  // membresías se borran en cascada. Ningún otro usuario ni proyecto se toca.
  const demoUser = { email: { endsWith: DEMO_DOMAIN } };
  await prisma.$transaction([
    prisma.project.deleteMany({ where: { members: { some: { role: Role.OWNER, user: demoUser } } } }),
    prisma.user.deleteMany({ where: demoUser }),
  ]);
  console.log('  ✓ Datos demo anteriores borrados');

  // ── 2. Usuarios ───────────────────────────────────────────────────────────
  const pw = await hash(DEMO_PASSWORD);
  const u = (name: string, email: string) =>
    prisma.user.create({ data: { name, email, passwordHash: pw, emailVerified: true, provider: 'LOCAL' } });

  const [alex, jordan, sofia, marcos, priya, lena, carlos, yuki, daniela, rafael, mia, tom, anya, luis, nina] = await Promise.all([
    u('Alex Demo',       'demo@taskflow.dev'),
    u('Jordan Dev',      'jordan@taskflow.dev'),
    u('Sofia QA',        'sofia@taskflow.dev'),
    u('Marcos Ruiz',     'marcos@taskflow.dev'),
    u('Priya Sharma',    'priya@taskflow.dev'),
    u('Lena Müller',     'lena@taskflow.dev'),
    u('Carlos Vega',     'carlos@taskflow.dev'),
    u('Yuki Tanaka',     'yuki@taskflow.dev'),
    u('Daniela Flores',  'daniela@taskflow.dev'),
    u('Rafael Ortiz',    'rafael@taskflow.dev'),
    u('Mia Chen',        'mia@taskflow.dev'),
    u('Tom Eriksson',    'tom@taskflow.dev'),
    u('Anya Petrova',    'anya@taskflow.dev'),
    u('Luis Navarro',    'luis@taskflow.dev'),
    u('Nina Kowalski',   'nina@taskflow.dev'),
  ]);
  console.log(`  ✓ 15 usuarios creados`);

  // ── 3. Proyectos ──────────────────────────────────────────────────────────
  const [pPlatform, pMobile, pGateway, pPayments, pAnalytics, pMarketing] = await Promise.all([
    prisma.project.create({
      data: {
        name: 'TaskFlow — Plataforma',
        description: 'Desarrollo del producto principal: autenticación, kanban, tiempo real y notificaciones.',
        slug: slug('taskflow-plataforma'),
        members: { create: [
          { userId: alex.id,    role: Role.OWNER  },
          { userId: jordan.id,  role: Role.ADMIN  },
          { userId: sofia.id,   role: Role.MEMBER },
          { userId: marcos.id,  role: Role.MEMBER },
          { userId: priya.id,   role: Role.MEMBER },
          { userId: lena.id,    role: Role.MEMBER },
          { userId: carlos.id,  role: Role.MEMBER },
          { userId: yuki.id,    role: Role.MEMBER },
        ]},
      },
    }),
    prisma.project.create({
      data: {
        name: 'App Móvil — iOS & Android',
        description: 'Aplicación nativa con React Native. Sincronización offline-first y notificaciones push.',
        slug: slug('app-movil'),
        members: { create: [
          { userId: alex.id,     role: Role.OWNER  },
          { userId: jordan.id,   role: Role.MEMBER },
          { userId: sofia.id,    role: Role.MEMBER },
          { userId: daniela.id,  role: Role.ADMIN  },
          { userId: rafael.id,   role: Role.MEMBER },
          { userId: mia.id,      role: Role.MEMBER },
        ]},
      },
    }),
    prisma.project.create({
      data: {
        name: 'API Gateway & Microservicios',
        description: 'Migración del monolito a arquitectura de microservicios con Kong API Gateway.',
        slug: slug('api-gateway'),
        members: { create: [
          { userId: alex.id,    role: Role.OWNER  },
          { userId: jordan.id,  role: Role.ADMIN  },
          { userId: marcos.id,  role: Role.MEMBER },
          { userId: tom.id,     role: Role.MEMBER },
          { userId: anya.id,    role: Role.MEMBER },
        ]},
      },
    }),
    prisma.project.create({
      data: {
        name: 'Sistema de Pagos',
        description: 'Integración con Stripe y PayPal. Soporte para suscripciones, webhooks y facturación.',
        slug: slug('sistema-pagos'),
        members: { create: [
          { userId: alex.id,    role: Role.OWNER  },
          { userId: jordan.id,  role: Role.MEMBER },
          { userId: sofia.id,   role: Role.ADMIN  },
          { userId: luis.id,    role: Role.MEMBER },
          { userId: nina.id,    role: Role.MEMBER },
          { userId: priya.id,   role: Role.MEMBER },
        ]},
      },
    }),
    prisma.project.create({
      data: {
        name: 'Dashboard Analytics',
        description: 'Panel de métricas en tiempo real: usuarios activos, retención, funnel de conversión.',
        slug: slug('dashboard-analytics'),
        members: { create: [
          { userId: alex.id,     role: Role.OWNER  },
          { userId: sofia.id,    role: Role.MEMBER },
          { userId: yuki.id,     role: Role.ADMIN  },
          { userId: mia.id,      role: Role.MEMBER },
          { userId: anya.id,     role: Role.MEMBER },
        ]},
      },
    }),
    prisma.project.create({
      data: {
        name: 'Rediseño de Marketing',
        description: 'Nuevo sitio web, landing pages y campaña de lanzamiento Q3.',
        slug: slug('rediseno-marketing'),
        members: { create: [
          { userId: alex.id,     role: Role.OWNER  },
          { userId: sofia.id,    role: Role.MEMBER },
          { userId: daniela.id,  role: Role.MEMBER },
          { userId: carlos.id,   role: Role.MEMBER },
          { userId: nina.id,     role: Role.MEMBER },
        ]},
      },
    }),
  ]);
  console.log(`  ✓ Proyectos →  ${[pPlatform, pMobile, pGateway, pPayments, pAnalytics, pMarketing].map(p => `"${p.name}"`).join(' | ')}`);

  // ── 4. Etiquetas por proyecto ─────────────────────────────────────────────
  const labelsA = await Promise.all([
    prisma.label.create({ data: { name: 'Bug',     color: '#ef4444', projectId: pPlatform.id } }),
    prisma.label.create({ data: { name: 'Feature', color: '#6366f1', projectId: pPlatform.id } }),
    prisma.label.create({ data: { name: 'UX',      color: '#8b5cf6', projectId: pPlatform.id } }),
    prisma.label.create({ data: { name: 'Backend', color: '#0ea5e9', projectId: pPlatform.id } }),
    prisma.label.create({ data: { name: 'Seguridad', color: '#f59e0b', projectId: pPlatform.id } }),
  ]);
  const [lBug, lFeature, lUX, lBackend, lSecurity] = labelsA;

  const labelsB = await Promise.all([
    prisma.label.create({ data: { name: 'iOS',     color: '#6366f1', projectId: pMobile.id } }),
    prisma.label.create({ data: { name: 'Android', color: '#22c55e', projectId: pMobile.id } }),
    prisma.label.create({ data: { name: 'UI',      color: '#ec4899', projectId: pMobile.id } }),
    prisma.label.create({ data: { name: 'Crash',   color: '#ef4444', projectId: pMobile.id } }),
  ]);
  const [lIOS, lAndroid, lUI, lCrash] = labelsB;

  const labelsC = await Promise.all([
    prisma.label.create({ data: { name: 'Infra',       color: '#0ea5e9', projectId: pGateway.id } }),
    prisma.label.create({ data: { name: 'Performance', color: '#f59e0b', projectId: pGateway.id } }),
    prisma.label.create({ data: { name: 'Migración',   color: '#8b5cf6', projectId: pGateway.id } }),
  ]);
  const [lInfra, lPerf, lMigration] = labelsC;

  const labelsD = await Promise.all([
    prisma.label.create({ data: { name: 'Stripe',    color: '#6366f1', projectId: pPayments.id } }),
    prisma.label.create({ data: { name: 'PayPal',    color: '#0ea5e9', projectId: pPayments.id } }),
    prisma.label.create({ data: { name: 'Crítico',   color: '#ef4444', projectId: pPayments.id } }),
    prisma.label.create({ data: { name: 'Compliance', color: '#f59e0b', projectId: pPayments.id } }),
  ]);
  const [lStripe, lPayPal, lCritical, lCompliance] = labelsD;

  console.log('  ✓ Etiquetas creadas');

  // ── 5. Tareas — TaskFlow Plataforma ───────────────────────────────────────
  const tasksPlataforma: TaskInput[] = [
    { title: 'Soporte para 2FA por TOTP',              description: 'Implementar autenticación de dos factores con apps como Google Authenticator.',          status: 'BACKLOG',     priority: 'HIGH',     position: 0, labelIds: [lFeature.id, lSecurity.id] },
    { title: 'Exportar tablero a PDF',                  description: 'Generar reporte PDF del estado actual del kanban con filtros aplicados.',                 status: 'BACKLOG',     priority: 'LOW',      position: 1, labelIds: [lFeature.id] },
    { title: 'Modo sin conexión (PWA)',                  description: 'Caché de tareas con Service Worker para operar sin internet.',                            status: 'BACKLOG',     priority: 'MEDIUM',   position: 2, labelIds: [lFeature.id] },
    { title: 'Webhooks para integraciones externas',    description: 'Permitir a terceros suscribirse a eventos como task.created y task.updated.',             status: 'BACKLOG',     priority: 'MEDIUM',   position: 3, labelIds: [lBackend.id] },
    { title: 'Paginación en listado de tareas',         description: 'Cursor-based pagination en GET /tasks para proyectos grandes.',                           status: 'TODO',        priority: 'MEDIUM',   position: 0, assigneeIds: [jordan.id, marcos.id], labelIds: [lBackend.id] },
    { title: 'Tests de integración — auth',             description: 'Cubrir registro, login, refresh y logout con tests de integración completos.',            status: 'TODO',        priority: 'HIGH',     position: 1, assigneeIds: [alex.id, jordan.id, priya.id], labelIds: [lBackend.id], dueDate: new Date(Date.now() + 3 * 86400000) },
    { title: 'Rate limiting por usuario',               description: 'Implementar throttling con Redis para prevenir abuso de la API.',                         status: 'TODO',        priority: 'HIGH',     position: 2, assigneeIds: [jordan.id, lena.id], labelIds: [lBackend.id, lSecurity.id] },
    { title: 'Búsqueda global con Elasticsearch',       description: 'Indexar tareas, proyectos y comentarios para búsqueda full-text.',                        status: 'TODO',        priority: 'LOW',      position: 3, assigneeIds: [carlos.id], labelIds: [lFeature.id, lBackend.id] },
    { title: 'Drag handle visible en tarjetas',         description: 'Agregar ícono de agarre en tarjetas para indicar que son arrastrables.',                  status: 'IN_PROGRESS', priority: 'LOW',      position: 0, assigneeIds: [alex.id, yuki.id], labelIds: [lUX.id] },
    { title: 'Auto-scroll al arrastrar tarjetas',       description: 'Scroll automático del tablero cuando se arrastra una tarjeta hacia los bordes.',          status: 'IN_PROGRESS', priority: 'MEDIUM',   position: 1, assigneeIds: [alex.id, jordan.id, marcos.id], labelIds: [lFeature.id, lUX.id] },
    { title: 'Múltiples asignados por tarea',           description: 'Soporte para asignar más de un usuario a cada tarea con avatares apilados.',              status: 'IN_PROGRESS', priority: 'HIGH',     position: 2, assigneeIds: [alex.id, jordan.id, sofia.id, priya.id], labelIds: [lFeature.id] },
    { title: 'Indicador de fecha vencida',              description: 'Resaltar en rojo las tarjetas con fecha límite vencida que no estén en DONE.',            status: 'IN_REVIEW',   priority: 'MEDIUM',   position: 0, assigneeIds: [sofia.id, lena.id], labelIds: [lUX.id], dueDate: new Date(Date.now() - 86400000) },
    { title: 'Fix: notificaciones duplicadas en socket', description: 'Al reconectar el socket se emiten eventos duplicados de task.created.',                  status: 'IN_REVIEW',   priority: 'HIGH',     position: 1, assigneeIds: [jordan.id, carlos.id], labelIds: [lBug.id] },
    { title: 'Historial de actividad paginado',         description: 'Cargar actividad de a 20 registros con botón "Ver más" al final del feed.',               status: 'IN_REVIEW',   priority: 'MEDIUM',   position: 2, assigneeIds: [alex.id, sofia.id, yuki.id], labelIds: [lFeature.id, lBackend.id] },
    { title: 'Autenticación JWT con refresh tokens',    status: 'DONE', priority: 'CRITICAL', position: 0, assigneeIds: [alex.id, marcos.id], labelIds: [lBackend.id] },
    { title: 'OAuth con Google y GitHub',               description: 'Login social usando Passport.js y estrategias OAuth2.',                                   status: 'DONE',        priority: 'HIGH',     position: 1, assigneeIds: [alex.id, priya.id], labelIds: [lFeature.id, lBackend.id] },
    { title: 'Kanban board con drag & drop',            description: 'Tablero con columnas por estado y reordenamiento mediante Angular CDK.',                  status: 'DONE',        priority: 'CRITICAL', position: 2, assigneeIds: [jordan.id, lena.id], labelIds: [lFeature.id, lUX.id] },
    { title: 'Sincronización en tiempo real',           description: 'WebSockets con Socket.io para reflejar cambios instantáneamente en todos los clientes.',  status: 'DONE',        priority: 'HIGH',     position: 3, assigneeIds: [alex.id, jordan.id, carlos.id], labelIds: [lBackend.id] },
    { title: 'Notificaciones in-app',                   description: 'Sistema de notificaciones con badge, campana y paginación.',                               status: 'DONE',        priority: 'MEDIUM',   position: 4, assigneeIds: [sofia.id, yuki.id], labelIds: [lFeature.id] },
    { title: 'Comentarios en tareas',                   description: 'Hilo de comentarios por tarea con soporte para edición y eliminación.',                   status: 'DONE',        priority: 'MEDIUM',   position: 5, assigneeIds: [alex.id, sofia.id, marcos.id], labelIds: [lFeature.id, lUX.id] },
  ];
  await createTasks(tasksPlataforma, pPlatform.id, alex.id);
  console.log(`  ✓ ${tasksPlataforma.length} tareas en "${pPlatform.name}"`);

  // ── 6. Tareas — App Móvil ─────────────────────────────────────────────────
  const tasksMobile: TaskInput[] = [
    { title: 'Setup React Native con Expo',             description: 'Configurar el proyecto base con Expo Router, TypeScript y ESLint.',                       status: 'DONE',        priority: 'CRITICAL', position: 0, assigneeIds: [jordan.id, daniela.id], labelIds: [lIOS.id, lAndroid.id] },
    { title: 'Pantalla de login/registro',              description: 'Formularios nativos con validación, manejo de errores y soporte de autorrelleno.',        status: 'DONE',        priority: 'CRITICAL', position: 1, assigneeIds: [alex.id, jordan.id, mia.id], labelIds: [lUI.id] },
    { title: 'Sincronización offline con SQLite',       description: 'Caché local con SQLite y reconciliación de conflictos al recuperar conexión.',            status: 'IN_PROGRESS', priority: 'HIGH',     position: 0, assigneeIds: [jordan.id, sofia.id, rafael.id], labelIds: [lIOS.id, lAndroid.id], dueDate: new Date(Date.now() + 7 * 86400000) },
    { title: 'Notificaciones push (FCM + APNs)',        description: 'Integrar Firebase Cloud Messaging para Android y Apple Push Notification para iOS.',      status: 'IN_PROGRESS', priority: 'HIGH',     position: 1, assigneeIds: [jordan.id, daniela.id], labelIds: [lIOS.id, lAndroid.id] },
    { title: 'Vista kanban adaptada a mobile',          description: 'Rediseñar el tablero kanban en una lista vertical scrollable con swipe para cambiar estado.', status: 'IN_REVIEW', priority: 'MEDIUM', position: 0, assigneeIds: [alex.id, sofia.id, mia.id], labelIds: [lUI.id] },
    { title: 'Biometría — Face ID / Fingerprint',       description: 'Autenticación biométrica como segunda opción de login rápido.',                           status: 'TODO',        priority: 'MEDIUM',   position: 0, assigneeIds: [jordan.id, rafael.id], labelIds: [lIOS.id, lAndroid.id] },
    { title: 'Fix: crash al abrir notificación fría',  description: 'La app crashea cuando el usuario toca una push notification con la app cerrada.',         status: 'TODO',        priority: 'CRITICAL', position: 1, assigneeIds: [sofia.id, daniela.id], labelIds: [lCrash.id], dueDate: new Date(Date.now() + 2 * 86400000) },
    { title: 'Soporte para iPad y tablets Android',    description: 'Layout responsivo con sidebar colapsable para pantallas grandes.',                         status: 'TODO',        priority: 'LOW',      position: 2, assigneeIds: [mia.id], labelIds: [lUI.id] },
    { title: 'Widget de tareas pendientes',             description: 'Widget de pantalla de inicio que muestre las 3 próximas tareas asignadas.',                status: 'BACKLOG',     priority: 'LOW',      position: 0, labelIds: [lIOS.id, lAndroid.id] },
    { title: 'Modo oscuro automático',                  description: 'Respetar la preferencia del sistema operativo para tema oscuro/claro.',                   status: 'BACKLOG',     priority: 'MEDIUM',   position: 1, assigneeIds: [mia.id, rafael.id], labelIds: [lUI.id] },
    { title: 'Deep links para tareas y proyectos',      description: 'Permitir abrir directamente una tarea desde un link externo (taskflow://task/123).',      status: 'BACKLOG',     priority: 'MEDIUM',   position: 2, labelIds: [lIOS.id, lAndroid.id] },
  ];
  await createTasks(tasksMobile, pMobile.id, alex.id);
  console.log(`  ✓ ${tasksMobile.length} tareas en "${pMobile.name}"`);

  // ── 7. Tareas — API Gateway ───────────────────────────────────────────────
  const tasksGateway: TaskInput[] = [
    { title: 'Inventario de endpoints del monolito',    description: 'Mapear todos los endpoints actuales con su carga promedio y dependencias internas.',      status: 'DONE',        priority: 'HIGH',     position: 0, assigneeIds: [alex.id, jordan.id, tom.id], labelIds: [lMigration.id] },
    { title: 'Configurar Kong API Gateway',             description: 'Instalar Kong en Kubernetes con plugins de autenticación JWT y rate limiting.',            status: 'DONE',        priority: 'CRITICAL', position: 1, assigneeIds: [jordan.id, anya.id], labelIds: [lInfra.id] },
    { title: 'Microservicio auth extraído',             description: 'Separar toda la lógica de autenticación al servicio auth-service independiente.',         status: 'DONE',        priority: 'CRITICAL', position: 2, assigneeIds: [jordan.id, marcos.id], labelIds: [lMigration.id, lInfra.id] },
    { title: 'Microservicio de notificaciones',         description: 'Extraer el sistema de notificaciones como servicio independiente con cola RabbitMQ.',     status: 'IN_PROGRESS', priority: 'HIGH',     position: 0, assigneeIds: [alex.id, jordan.id, tom.id], labelIds: [lMigration.id], dueDate: new Date(Date.now() + 10 * 86400000) },
    { title: 'Tracing distribuido con Jaeger',          description: 'Instrumentar todos los servicios con OpenTelemetry para trazabilidad end-to-end.',        status: 'IN_PROGRESS', priority: 'MEDIUM',   position: 1, assigneeIds: [jordan.id, anya.id], labelIds: [lInfra.id, lPerf.id] },
    { title: 'Circuit breaker con Resilience4J',        description: 'Prevenir cascada de fallos entre servicios con patron circuit breaker.',                  status: 'IN_REVIEW',   priority: 'HIGH',     position: 0, assigneeIds: [alex.id, marcos.id], labelIds: [lInfra.id] },
    { title: 'Benchmark comparativo mono vs micro',     description: 'Medir latencia P95/P99 y throughput antes y después de la migración.',                   status: 'TODO',        priority: 'MEDIUM',   position: 0, assigneeIds: [jordan.id, tom.id], labelIds: [lPerf.id] },
    { title: 'Microservicio de proyectos y tareas',     description: 'El servicio más grande — extraer toda la lógica de proyectos, tareas y permisos.',        status: 'TODO',        priority: 'CRITICAL', position: 1, assigneeIds: [alex.id, jordan.id, anya.id], labelIds: [lMigration.id], dueDate: new Date(Date.now() + 20 * 86400000) },
    { title: 'Service mesh con Istio',                  description: 'Gestión de tráfico, mTLS entre servicios y políticas de autorización.',                   status: 'BACKLOG',     priority: 'MEDIUM',   position: 0, assigneeIds: [tom.id], labelIds: [lInfra.id] },
    { title: 'API versioning — estrategia v1/v2',       description: 'Definir estrategia de deprecación y coexistencia de versiones de la API.',                status: 'BACKLOG',     priority: 'LOW',      position: 1, labelIds: [lInfra.id] },
  ];
  await createTasks(tasksGateway, pGateway.id, alex.id);
  console.log(`  ✓ ${tasksGateway.length} tareas en "${pGateway.name}"`);

  // ── 8. Tareas — Sistema de Pagos ─────────────────────────────────────────
  const tasksPayments: TaskInput[] = [
    { title: 'Integración básica con Stripe',           description: 'Pagos únicos con tarjeta. Manejo de errores de red y tarjetas rechazadas.',              status: 'DONE',        priority: 'CRITICAL', position: 0, assigneeIds: [alex.id, luis.id], labelIds: [lStripe.id] },
    { title: 'Suscripciones recurrentes Stripe',        description: 'Planes mensuales/anuales, upgrades, downgrades y cancelaciones con proration.',          status: 'DONE',        priority: 'CRITICAL', position: 1, assigneeIds: [alex.id, sofia.id, nina.id], labelIds: [lStripe.id] },
    { title: 'Webhooks de Stripe validados',            description: 'Endpoint para recibir eventos de Stripe con validación de firma y retry automático.',    status: 'DONE',        priority: 'HIGH',     position: 2, assigneeIds: [jordan.id, luis.id], labelIds: [lStripe.id, lCritical.id] },
    { title: 'Integración con PayPal',                  description: 'Pagos únicos y suscripciones via PayPal como alternativa a Stripe.',                     status: 'IN_PROGRESS', priority: 'HIGH',     position: 0, assigneeIds: [sofia.id, nina.id], labelIds: [lPayPal.id], dueDate: new Date(Date.now() + 5 * 86400000) },
    { title: 'Portal de facturación autoadministrado',  description: 'Página donde el usuario gestiona su suscripción, descarga facturas y cambia método.',    status: 'IN_PROGRESS', priority: 'MEDIUM',   position: 1, assigneeIds: [alex.id, sofia.id, priya.id], labelIds: [lStripe.id] },
    { title: 'Fix: cobro doble en plan anual',          description: 'Bug reportado en producción: al hacer upgrade desde plan mensual se cobra dos veces.',   status: 'IN_REVIEW',   priority: 'CRITICAL', position: 0, assigneeIds: [alex.id, jordan.id, sofia.id, luis.id], labelIds: [lCritical.id, lStripe.id], dueDate: new Date(Date.now() - 2 * 86400000) },
    { title: 'Emisión de facturas PDF',                 description: 'Generar facturas PDF con logo, datos fiscales y desglose de impuestos.',                  status: 'TODO',        priority: 'MEDIUM',   position: 0, assigneeIds: [sofia.id, nina.id], labelIds: [lCompliance.id] },
    { title: 'Soporte para múltiples monedas',          description: 'USD, EUR, MXN con conversión automática según la región del usuario.',                   status: 'TODO',        priority: 'MEDIUM',   position: 1, assigneeIds: [jordan.id, priya.id], labelIds: [lStripe.id, lPayPal.id] },
    { title: 'Auditoría PCI DSS nivel 1',               description: 'Revisión completa de la implementación para cumplir con PCI DSS nivel 1.',               status: 'TODO',        priority: 'HIGH',     position: 2, assigneeIds: [alex.id, luis.id], labelIds: [lCompliance.id, lCritical.id], dueDate: new Date(Date.now() + 30 * 86400000) },
    { title: 'Reembolsos parciales automatizados',      description: 'Lógica de reembolso prorrateado para cancelaciones en mitad de período.',                status: 'BACKLOG',     priority: 'MEDIUM',   position: 0, labelIds: [lStripe.id, lPayPal.id] },
    { title: 'Detección de fraude con Stripe Radar',   description: 'Configurar reglas personalizadas en Stripe Radar y alertas de fraude.',                  status: 'BACKLOG',     priority: 'HIGH',     position: 1, assigneeIds: [nina.id], labelIds: [lStripe.id, lCritical.id] },
  ];
  await createTasks(tasksPayments, pPayments.id, alex.id);
  console.log(`  ✓ ${tasksPayments.length} tareas en "${pPayments.name}"`);

  // ── 9. Tareas — Dashboard Analytics ─────────────────────────────────────
  const tasksAnalytics: TaskInput[] = [
    { title: 'Pipeline de eventos con Kafka',           description: 'Captura de eventos de usuario (clicks, navegación, acciones) a través de Kafka topics.',  status: 'DONE',        priority: 'HIGH',     position: 0, assigneeIds: [alex.id, yuki.id] },
    { title: 'Modelo de datos en ClickHouse',           description: 'Diseño de tablas OLAP optimizadas para consultas de agregación sobre millones de filas.', status: 'DONE',        priority: 'HIGH',     position: 1, assigneeIds: [alex.id, sofia.id, anya.id] },
    { title: 'Gráfica de usuarios activos (DAU/MAU)',   description: 'Serie de tiempo con filtros por rango de fecha, plan y país.',                            status: 'IN_PROGRESS', priority: 'HIGH',     position: 0, assigneeIds: [sofia.id, yuki.id], dueDate: new Date(Date.now() + 4 * 86400000) },
    { title: 'Funnel de conversión',                    description: 'Visualización del funnel: visita → registro → primer proyecto → pago.',                  status: 'IN_PROGRESS', priority: 'HIGH',     position: 1, assigneeIds: [alex.id, sofia.id, mia.id] },
    { title: 'Mapa de calor de actividad',              description: 'Heatmap semanal de actividad por hora (estilo GitHub contributions).',                    status: 'IN_REVIEW',   priority: 'MEDIUM',   position: 0, assigneeIds: [sofia.id, anya.id] },
    { title: 'Alertas automáticas por anomalías',       description: 'Detectar caídas en métricas clave y enviar alerta por email/Slack.',                     status: 'TODO',        priority: 'MEDIUM',   position: 0, assigneeIds: [alex.id, yuki.id] },
    { title: 'Exportación de reportes a CSV/Excel',     description: 'Permitir descargar cualquier gráfica como datos tabulares.',                              status: 'TODO',        priority: 'LOW',      position: 1, assigneeIds: [mia.id] },
    { title: 'Dashboard embebible para clientes',       description: 'Iframe embebible con token de solo lectura para que clientes vean sus métricas.',        status: 'BACKLOG',     priority: 'LOW',      position: 0 },
    { title: 'Retención por cohortes',                  description: 'Análisis de retención semana a semana para cohortes de usuarios registrados.',            status: 'BACKLOG',     priority: 'MEDIUM',   position: 1, assigneeIds: [sofia.id, anya.id] },
  ];
  await createTasks(tasksAnalytics, pAnalytics.id, alex.id);
  console.log(`  ✓ ${tasksAnalytics.length} tareas en "${pAnalytics.name}"`);

  // ── 10. Tareas — Marketing ────────────────────────────────────────────────
  const tasksMarketing: TaskInput[] = [
    { title: 'Definir paleta de colores y tipografía',  description: 'Seleccionar paleta de marca, escala tipográfica y tokens de diseño en Figma.',           status: 'DONE',        priority: 'HIGH',     position: 0, assigneeIds: [alex.id, daniela.id] },
    { title: 'Wireframes de la landing page',           description: 'Sketches en baja fidelidad de hero, features, pricing y footer.',                        status: 'DONE',        priority: 'HIGH',     position: 1, assigneeIds: [sofia.id, carlos.id] },
    { title: 'Diseño en Figma — componentes',           description: 'Biblioteca de componentes UI: botones, cards, nav, inputs en modo claro y oscuro.',      status: 'DONE',        priority: 'HIGH',     position: 2, assigneeIds: [sofia.id, daniela.id] },
    { title: 'Diseño en Figma — landing completa',      description: 'Mockup pixel-perfect de todas las secciones en desktop, tablet y mobile.',               status: 'IN_PROGRESS', priority: 'HIGH',     position: 0, assigneeIds: [alex.id, sofia.id, daniela.id], dueDate: new Date(Date.now() + 5 * 86400000) },
    { title: 'Copywriting — hero y propuesta de valor', description: 'Redactar el headline, subheadline y CTA principal. A/B test con 2 variantes.',           status: 'IN_PROGRESS', priority: 'HIGH',     position: 1, assigneeIds: [sofia.id, nina.id] },
    { title: 'Desarrollo landing — sección hero',       description: 'Implementar la sección hero con animación de entrada y video de producto.',               status: 'IN_REVIEW',   priority: 'MEDIUM',   position: 0, assigneeIds: [alex.id, carlos.id] },
    { title: 'Integración con Mailchimp',               description: 'Formulario de captura de emails conectado a Mailchimp con doble opt-in.',                 status: 'TODO',        priority: 'MEDIUM',   position: 0, assigneeIds: [sofia.id, nina.id] },
    { title: 'Sección de precios con toggle anual/mes', description: 'Tabla de precios con toggle mensual/anual y destacado del plan recomendado.',             status: 'TODO',        priority: 'HIGH',     position: 1, assigneeIds: [alex.id, carlos.id] },
    { title: 'Blog técnico — primeros 3 artículos',     description: 'Artículos sobre arquitectura, decisiones técnicas y behind the scenes de TaskFlow.',     status: 'TODO',        priority: 'LOW',      position: 2, assigneeIds: [daniela.id] },
    { title: 'SEO: meta tags, OG, sitemap',             description: 'Implementar Open Graph, Twitter Cards, sitemap.xml y robots.txt.',                       status: 'BACKLOG',     priority: 'MEDIUM',   position: 0, assigneeIds: [carlos.id] },
    { title: 'Google Analytics 4 + Tag Manager',        description: 'Configurar GA4 con eventos personalizados para el funnel de conversión.',                 status: 'BACKLOG',     priority: 'MEDIUM',   position: 1, assigneeIds: [sofia.id, nina.id] },
    { title: 'Campaña Product Hunt',                    description: 'Preparar kit de lanzamiento en Product Hunt: GIF, descripción, primer comentario.',      status: 'BACKLOG',     priority: 'HIGH',     position: 2, assigneeIds: [alex.id, sofia.id, daniela.id] },
  ];
  await createTasks(tasksMarketing, pMarketing.id, alex.id);
  console.log(`  ✓ ${tasksMarketing.length} tareas en "${pMarketing.name}"`);

  // ── 11. Comentarios ───────────────────────────────────────────────────────
  const tasksWithComments = await prisma.task.findMany({
    where: { status: { in: ['IN_PROGRESS', 'IN_REVIEW'] } },
    take: 8,
    orderBy: { createdAt: 'asc' },
  });

  const commentThreads: { content: string; authorId: string; taskId: string }[] = [];

  if (tasksWithComments[0]) {
    commentThreads.push(
      { content: 'Ya tengo el prototipo funcionando en local. Subo PR hoy.',                           authorId: alex.id,   taskId: tasksWithComments[0].id },
      { content: 'Revisé el código — hay un edge case cuando el contenedor tiene padding. Lo agrego.', authorId: jordan.id, taskId: tasksWithComments[0].id },
      { content: 'Probé en Firefox y Safari, todo bien. Solo falta test en móvil.',                    authorId: sofia.id,  taskId: tasksWithComments[0].id },
    );
  }
  if (tasksWithComments[1]) {
    commentThreads.push(
      { content: 'Los tests de Cypress pasan. Falta revisar en Safari móvil.',                         authorId: jordan.id, taskId: tasksWithComments[1].id },
      { content: '¿Probaron en iOS 16? Hubo un cambio en WebKit que puede afectar.',                   authorId: sofia.id,  taskId: tasksWithComments[1].id },
    );
  }
  if (tasksWithComments[2]) {
    commentThreads.push(
      { content: 'La migración de auth está lista en staging. Pido review.',                           authorId: jordan.id, taskId: tasksWithComments[2].id },
      { content: 'LGTM. Solo cambiaría el manejo del error 401 — ahora devuelve HTML en vez de JSON.', authorId: alex.id,   taskId: tasksWithComments[2].id },
      { content: 'Corregido. Re-desplegado en staging.',                                                authorId: jordan.id, taskId: tasksWithComments[2].id },
    );
  }
  if (tasksWithComments[3]) {
    commentThreads.push(
      { content: 'Crash reproducido en Android 12. Parece ser un problema con el deep link handler.',  authorId: sofia.id,  taskId: tasksWithComments[3].id },
      { content: 'Confirmo, mismo crash en iOS 17. Prioridad alta.',                                   authorId: jordan.id, taskId: tasksWithComments[3].id },
    );
  }
  if (tasksWithComments[4]) {
    commentThreads.push(
      { content: 'El bug de cobro doble está confirmado en prod. 3 clientes afectados ya reportaron.', authorId: alex.id,   taskId: tasksWithComments[4].id },
      { content: 'Identifiqué la causa — el webhook de upgrade se dispara dos veces por un retry.',    authorId: jordan.id, taskId: tasksWithComments[4].id },
      { content: 'Fix en staging. ¿Hacemos hotfix ahora o esperamos la ventana de mantenimiento?',     authorId: sofia.id,  taskId: tasksWithComments[4].id },
      { content: 'Hotfix ahora. No podemos dejar cobros dobles en prod ni un día más.',                authorId: alex.id,   taskId: tasksWithComments[4].id },
    );
  }
  if (tasksWithComments[5]) {
    commentThreads.push(
      { content: 'El funnel ya trackea registro y primer proyecto. Falta el evento de pago.',          authorId: sofia.id,  taskId: tasksWithComments[5].id },
      { content: 'Agregué el evento payment_completed con metadata del plan. Revisar.',                 authorId: alex.id,   taskId: tasksWithComments[5].id },
    );
  }

  if (commentThreads.length) {
    await prisma.comment.createMany({ data: commentThreads });
    console.log(`  ✓ ${commentThreads.length} comentarios creados`);
  }

  // ── Resumen ───────────────────────────────────────────────────────────────
  const totalTasks = tasksPlataforma.length + tasksMobile.length + tasksGateway.length +
                     tasksPayments.length + tasksAnalytics.length + tasksMarketing.length;

  console.log(`\n✅  Seed completado — ${totalTasks} tareas en 6 proyectos.\n`);
  console.log('  Credenciales de acceso (la misma contraseña para los 15 usuarios demo):');
  console.log('    demo@taskflow.dev · jordan@taskflow.dev · sofia@taskflow.dev');
  console.log(`    Contraseña: ${DEMO_PASSWORD}`);
  if (!process.env.SEED_PASSWORD?.trim()) {
    console.log('    Es aleatoria y cambia en cada seed; para fijarla, define SEED_PASSWORD en .env.');
  }
  console.log('');
}

main()
  .catch((e) => {
    // A demo user who created tasks or comments in a project that is not demo cannot be deleted (Restrict).
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2003') {
      console.error('❌  Un usuario demo tiene tareas o comentarios en un proyecto que no es demo: bórralos antes de recargar los datos demo.');
    } else {
      console.error('❌  Error en seed:', e);
    }
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
