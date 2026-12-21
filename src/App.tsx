import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { MainLayout } from './components/MainLayout'
import { AccessPage } from './pages/AccessPage'
import { DashboardPage } from './pages/DashboardPage'
import { PDVPage } from './pages/PDVPage'
import { ProdutosPage } from './pages/ProdutosPage'
import { EstoquePage } from './pages/EstoquePage'
import { EntradasPage } from './pages/EntradasPage'
import { ImportarNotaPage } from './pages/ImportarNotaPage'
import { FuncionariosPage } from './pages/FuncionariosPage'
import { SaidasPage } from './pages/SaidasPage'
import { ClientesPage, FornecedoresPage } from './pages/ClientesPage'
import { CaixaPage } from './pages/CaixaPage'
import { RelatoriosPage } from './pages/RelatoriosPage'
import { ConfiguracoesPage } from './pages/ConfiguracoesPage'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/access/:token" element={<AccessPage />} />
        <Route element={<MainLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="/pdv" element={<PDVPage />} />
          <Route path="/produtos" element={<ProdutosPage />} />
          <Route path="/estoque" element={<EstoquePage />} />
          <Route path="/entradas" element={<EntradasPage />} />
          <Route path="/entradas/importar" element={<ImportarNotaPage />} />
          <Route path="/saidas" element={<SaidasPage />} />
          <Route path="/clientes" element={<ClientesPage />} />
          <Route path="/fornecedores" element={<FornecedoresPage />} />
          <Route path="/funcionarios" element={<FuncionariosPage />} />
          <Route path="/caixa" element={<CaixaPage />} />
          <Route path="/relatorios" element={<RelatoriosPage />} />
          <Route path="/configuracoes" element={<ConfiguracoesPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
