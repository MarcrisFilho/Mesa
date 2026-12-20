import './glass.css'

/*
 * Vidro fumê: base sólida legível em qualquer fundo; o desfoque entra só onde
 * o navegador suporta. Uso reservado a barras flutuantes de ação, nunca sobre
 * texto de ficha, recursos, mapa ou pistas.
 */
export default function Glass({as: Tag = 'div', className = '', children, ...props}) {
  return (
    <Tag className={`glass ${className}`.trim()} {...props}>
      {children}
    </Tag>
  )
}
