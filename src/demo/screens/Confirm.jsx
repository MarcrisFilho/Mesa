import {useId} from 'react'
import {Modal} from '../../components/UI.jsx'

export default function Confirm({title, text, action, onConfirm, onClose}) {
  const id = useId()
  return (
    <Modal onClose={onClose} ariaLabel={title} className="demo-dialog">
      <div className="demo-confirm">
        <h2 id={id}>{title}</h2>
        <p>{text}</p>
        <div className="btn-row">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Continuar aqui
          </button>
          <button type="button" className="btn btn-danger-outline" onClick={onConfirm}>
            {action}
          </button>
        </div>
      </div>
    </Modal>
  )
}
