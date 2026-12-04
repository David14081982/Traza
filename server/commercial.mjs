import { randomUUID } from 'node:crypto';
import { supabaseHeaders } from './supabase-rest.mjs';

const error = (status, message) => Object.assign(new Error(message), { status });
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const stripeId = value => typeof value === 'string' ? value : value?.id;

export function createCommercialService(config, fetchImpl, stripeClient) {
  async function rpc(name, args) {
    const response = await fetchImpl(`${config.supabaseUrl}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: { ...supabaseHeaders(config.serviceKey), 'Content-Type': 'application/json' },
      body: JSON.stringify(args), signal: AbortSignal.timeout(15000),
    });
    let value;
    try { value = await response.json(); } catch { throw error(502, 'El servicio comercial no devolvió una respuesta válida.'); }
    if (!response.ok) {
      if (value.message?.includes('ADMIN_REQUIRED')) throw error(403, 'Esta cuenta no tiene permisos de administración.');
      if (value.message?.includes('ACCOUNT_NOT_FOUND')) throw error(404, 'No se encontró esa cuenta comercial.');
      if (value.message?.includes('INVALID_PAGE')) throw error(400, 'La página solicitada no es válida.');
      if (value.message?.includes('INSUFFICIENT_CREDITS')) throw error(402, 'No tienes créditos de prueba suficientes. No se llamó a la IA.');
      if (value.message?.includes('AI_DAILY_BUDGET_EXCEEDED')) throw error(429, 'Se agotó el presupuesto diario de IA del servicio. No se llamó al proveedor.');
      if (value.message?.includes('Operation identity mismatch')) throw error(409, 'El identificador de operación ya pertenece a otra solicitud.');
      if (value.message?.includes('current test subscription')) throw error(409, 'Ya tienes una suscripción de prueba activa. Cancélala antes de contratar otra.');
      throw error(502, 'No se completó la transacción. Comprueba que las migraciones del servicio comercial estén aplicadas.');
    }
    return Array.isArray(value) && value.length === 1 ? value[0] : value;
  }
  const account = async userId => {
    const snapshot = await rpc('commercial_account_snapshot', { p_user: userId });
    if (config.dailyMicros) snapshot.costs = await rpc('ai_budget_snapshot', {p_user:userId,p_admin:false});
    if(config.freeAccess){snapshot.accessMode='free';snapshot.limits={projects:null};snapshot.prices=[];}
    return snapshot;
  };
  return {
    rpc, account,
    adminAccounts: async (actor,query) => {
      if([...query.keys()].some(key=>!['after','limit'].includes(key))||[...query.keys()].some(key=>query.getAll(key).length!==1))throw error(400,'Parámetros de consulta inválidos.');
      const after=query.get('after')||null,limit=query.has('limit')?Number(query.get('limit')):20;
      if(after&&!uuid(after)||!Number.isInteger(limit)||limit<1||limit>50)throw error(400,'Cursor o límite inválido.');
      return rpc('commercial_admin_accounts',{p_actor:actor,p_after:after,p_limit:limit});
    },
    adminAccountDetail: async (actor,query) => {
      if([...query.keys()].some(key=>!['userId','page','limit'].includes(key))||[...query.keys()].some(key=>query.getAll(key).length!==1))throw error(400,'Parámetros de consulta inválidos.');
      const userId=query.get('userId'),page=query.has('page')?Number(query.get('page')):0,limit=query.has('limit')?Number(query.get('limit')):20;
      if(!uuid(userId)||!Number.isInteger(page)||page<0||page>10000||!Number.isInteger(limit)||limit<1||limit>50)throw error(400,'Cuenta o página inválida.');
      const detail=await rpc('commercial_admin_account_detail',{p_actor:actor,p_user:userId,p_page:page,p_limit:limit});
      if(config.dailyMicros)detail.costs=await rpc('ai_budget_snapshot',{p_user:userId,p_admin:false});
      return detail;
    },
    admin: async userId => {
      const snapshot = await rpc('commercial_admin_snapshot', { p_actor: userId });
      if (config.dailyMicros) snapshot.costs = await rpc('ai_budget_snapshot', {p_user:userId,p_admin:true});
      return snapshot;
    },
    async updatePrice(userId, input) {
      if (typeof input.product !== 'string' || input.product.length > 50 || !Number.isSafeInteger(input.amount) || input.amount < 1 || input.amount > 100000000 || typeof input.active !== 'boolean' || typeof input.reason !== 'string' || input.reason.trim().length < 5 || input.reason.length > 1000) throw error(400, 'Indica producto, precio válido en centavos, estado y un motivo de al menos 5 caracteres.');
      await rpc('update_commercial_price', { p_actor: userId, p_product: input.product, p_amount: input.amount, p_active: input.active, p_reason: input.reason.trim() });
      return { updated: true, testMode: true };
    },
    async checkout(userId, input) {
      if (typeof input.product !== 'string' || input.product.length > 50 || (input.projectId !== undefined && !uuid(input.projectId)) || (input.orderId !== undefined && !uuid(input.orderId))) throw error(400, 'Producto o identificador de proyecto inválido.');
      if (input.product === 'project' && !input.projectId) throw error(400, 'Selecciona el proyecto que tendrá 90 días de edición.');
      const order = await rpc('create_test_order', { p_user: userId, p_id: input.orderId || randomUUID(), p_product: input.product, p_project: input.projectId || null });
      const stripe = await stripeClient();
      const metadata = { order_id: order.id, user_id: userId, product: order.product, environment: 'test' };
      const session = await stripe.checkout.sessions.create({
        mode: order.interval ? 'subscription' : 'payment', client_reference_id: userId, metadata,
        ...(order.interval ? { subscription_data: { metadata } } : {}),
        line_items: [{ quantity: 1, price_data: { currency: 'mxn', unit_amount: order.amount, product_data: { name: `TRAZA PRUEBA · ${order.product}` }, ...(order.interval ? { recurring: { interval: order.interval } } : {}) } }],
        success_url: `${config.origin}/?checkout=test-success`, cancel_url: `${config.origin}/?checkout=test-cancelled`,
      }, { idempotencyKey: `traza-test-${order.id}` });
      if (session.livemode !== false || !session.url?.startsWith('https://checkout.stripe.com/')) throw error(502, 'Respuesta de pago de prueba inválida.');
      const response = await fetchImpl(`${config.supabaseUrl}/rest/v1/commercial_orders?id=eq.${order.id}&user_id=eq.${userId}`, {
        method: 'PATCH', headers: { ...supabaseHeaders(config.serviceKey), 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkout_id: session.id }), signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw error(502, 'No se pudo asociar la sesión de prueba a la orden.');
      return { url: session.url, orderId: order.id, testMode: true, fulfillment: true };
    },
    async cancel(userId) {
      const snapshot = await account(userId);
      if (!snapshot.account.subscription_id || snapshot.account.plan === 'free') throw error(409, 'No hay una suscripción de prueba activa.');
      const stripe = await stripeClient();
      const subscription = await stripe.subscriptions.update(snapshot.account.subscription_id, { cancel_at_period_end: true });
      if (subscription.livemode !== false) throw error(502, 'La suscripción no pertenece al entorno de pruebas.');
      return { testMode: true, cancelAtPeriodEnd: true, periodEnd: snapshot.account.period_end, message: 'Cancelación solicitada; el webhook confirmará el estado. El acceso continúa hasta el fin del periodo.' };
    },
    async webhook(event) {
      if (event.livemode !== false) throw error(400, 'Eventos de producción bloqueados.');
      const object = event.data?.object || {};
      let context = {};
      if (event.type === 'checkout.session.completed') {
        context = { orderId: object.metadata?.order_id, userId: object.client_reference_id, checkoutId: object.id, subscriptionId: stripeId(object.subscription), amount: object.amount_total, currency: object.currency, paymentStatus: object.payment_status };
      } else if (['invoice.paid', 'invoice.payment_succeeded'].includes(event.type)) {
        const subscriptionId = stripeId(object.parent?.subscription_details?.subscription || object.subscription);
        if (subscriptionId) {
          const stripe = await stripeClient();
          const subscription = await stripe.subscriptions.retrieve(subscriptionId);
          if (subscription.livemode !== false) throw error(400, 'Suscripción de producción bloqueada.');
          const period = object.lines?.data?.find(line => line.period?.end)?.period;
          context = { orderId: subscription.metadata?.order_id, userId: subscription.metadata?.user_id, subscriptionId, invoiceId: object.id, amount: object.amount_paid, currency: object.currency,
            periodStart: period?.start ?? subscription.current_period_start ?? subscription.items?.data?.[0]?.current_period_start,
            periodEnd: period?.end ?? subscription.current_period_end ?? subscription.items?.data?.[0]?.current_period_end };
        }
      } else if (['customer.subscription.updated', 'customer.subscription.deleted'].includes(event.type)) {
        context = { orderId: object.metadata?.order_id, userId: object.metadata?.user_id, subscriptionId: object.id, status: object.status, cancelAtPeriodEnd: object.cancel_at_period_end };
      }
      if (context.orderId !== undefined && !uuid(context.orderId)) throw error(400, 'Orden de webhook inválida.');
      return rpc('apply_test_billing_event', { p_event: event, p_context: context });
    },
  };
}
