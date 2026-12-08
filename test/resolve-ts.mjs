export async function resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/.test(specifier)) {
    try { return await next(specifier + '.ts', context); } catch { /* tenta o padrão */ }
  }
  return next(specifier, context);
}
