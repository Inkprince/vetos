/**
 * Auth0 post-login Action: puts the VetOS claims into access tokens.
 * Secrets: PORTAL_CLIENT_ID. CLINICS is a JSON map of portal slug to { tenant_id, org_id }.
 */
exports.onExecutePostLogin = async (event, api) => {
  const NAMESPACE = 'https://vetos.app/';
  const meta = event.user.app_metadata ?? {};
  let { role, tenant_id: tenantId, org_id: orgId } = meta;

  // A new pet owner arrives from a clinic's page. Staff roles only ever come from an invitation.
  if (!role && event.client.client_id === event.secrets.PORTAL_CLIENT_ID) {
    const clinic = JSON.parse(event.secrets.CLINICS)[event.request.query.tenant_hint];
    if (!clinic) return api.access.deny('Choose your clinic first.');
    role = 'pet_owner';
    tenantId = clinic.tenant_id;
    orgId = clinic.org_id;
    api.user.setAppMetadata('role', role);
    api.user.setAppMetadata('tenant_id', tenantId);
    api.user.setAppMetadata('org_id', orgId);
  }
  if (!role) return api.access.deny('Your account has not been invited to VetOS.');
  if (!event.user.email_verified) return api.access.deny('Please verify your email first.');

  const claims = {
    role,
    tenant_id: tenantId ?? null,
    org_id: orgId ?? null,
    sid: event.session?.id,
    email: event.user.email,
    name: event.user.name,
    permissions: event.authorization?.permissions ?? [],
  };
  for (const [key, value] of Object.entries(claims))
    api.accessToken.setCustomClaim(NAMESPACE + key, value);
};
