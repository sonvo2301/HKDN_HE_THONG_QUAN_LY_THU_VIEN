import { createContext, useContext } from 'react'
import { createPortal } from 'react-dom'

/*
  Context cung cap phan tu DOM o goc phai thanh Topbar (AdminLayout)
  de cac trang con co the day cac nut hanh dong len vi tri goc phai Topbar.
*/
export const TopbarActionsContext = createContext(null)

/*
  Component TopbarActions
  Render cac nut hanh dong vao goc phai Topbar thong qua React Portal.
  Neu trang duoc render doc lap (vi du trong unit test khong boc AdminLayout),
  se tu dong render du phong ngay trong trang.
*/
export function TopbarActions({ children }) {
  const portalTarget = useContext(TopbarActionsContext)
  if (!children) return null
  if (portalTarget) {
    return createPortal(children, portalTarget)
  }
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
      {children}
    </div>
  )
}
