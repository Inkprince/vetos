/** Imported first by every entry point, so instrumentation wraps http and pg before they load. */
export async function startTelemetry(service: string): Promise<() => Promise<void>> {
  const connectionString = process.env['APPLICATIONINSIGHTS_CONNECTION_STRING'];
  if (!connectionString) return async () => undefined;
  process.env['OTEL_SERVICE_NAME'] ??= service;
  const { useAzureMonitor, shutdownAzureMonitor } = await import('@azure/monitor-opentelemetry');
  useAzureMonitor({
    azureMonitorExporterOptions: { connectionString },
    samplingRatio: 0.5,
    instrumentationOptions: {
      postgreSql: { enabled: true },
      redis: { enabled: true },
      http: { enabled: true },
    },
  });
  return shutdownAzureMonitor;
}
