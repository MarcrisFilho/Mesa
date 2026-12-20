import {useNavigate} from 'react-router-dom'
import {useDemo} from '../context.js'
import Confirm from './Confirm.jsx'

export function LeaveDialog({onClose}) {
  const {session} = useDemo()
  const navigate = useNavigate()
  return (
    <Confirm
      title="Sair da demonstração?"
      text="O caso de treino e o que você escreveu nele serão apagados deste navegador."
      action="Sair e apagar"
      onClose={onClose}
      onConfirm={() => {
        session.leave()
        navigate('/', {state: {fromDemo: true}})
      }}
    />
  )
}
