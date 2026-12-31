import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardList,
} from 'lucide-react'
import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Title,
  Tooltip,
} from 'chart.js'
import { Bar, Doughnut } from 'react-chartjs-2'
import MetricCard from '../components/MetricCard'
import aiApi from '../services/aiApi'
import statsApi from '../services/statsApi'
import { useAutoRefresh } from '../hooks/useAutoRefresh'

/* Đăng ký các mô-đun cần thiết của Chart.js để vẽ biểu đồ */
ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  ArcElement,
  Title,
  Tooltip,
  Legend
)

/*
 * Trang tổng quan điều hành thư viện hiển thị các chỉ số KPI, biểu đồ Chart.js và đơn cần xử lý.
 */
export default function DashboardOverviewPage() {
  const navigate = useNavigate()
  const [metrics, setMetrics] = useState(null)
  const [activityOrders, setActivityOrders] = useState([])
  const [activityPeriod, setActivityPeriod] = useState('week')
  const [categoryShare, setCategoryShare] = useState(null)
  const [recentOrders, setRecentOrders] = useState([])
  const [chatFeedbackMetrics, setChatFeedbackMetrics] = useState(null)
  const [loading, setLoading] = useState(true)
  const mountedRef = useRef(true)

  async function loadDashboardData({ silent = false } = {}) {
    try {
      const [metricData, ordersForChart, shareData, ordersData] = await Promise.all([
        statsApi.getMetrics(),
        statsApi.getActivityOrders(),
        statsApi.getCategoryShare(),
        statsApi.getRecentOrders(),
      ])

      if (!mountedRef.current) return
      setMetrics(metricData)
      setActivityOrders(ordersForChart)
      setCategoryShare(shareData)
      setRecentOrders(ordersData)
    } catch (error) {
      console.error('Lỗi khi tải dữ liệu trang tổng quan:', error)
    } finally {
      if (!silent && mountedRef.current) setLoading(false)
    }
  }

  useEffect(() => {
    mountedRef.current = true
    loadDashboardData()
    return () => {
      mountedRef.current = false
    }
  }, [])

  useAutoRefresh(() => loadDashboardData({ silent: true }), {
    topics: ['/topic/orders'],
    intervalMs: 12000
  })

  useEffect(() => {
    let active = true
    aiApi.getChatFeedbackMetrics()
      .then((data) => {
        if (active) setChatFeedbackMetrics(data)
      })
      .catch((error) => {
        if (error?.response?.status !== 403 && active) {
          console.warn('Không thể tải chỉ số phản hồi chatbot:', error?.message || error)
        }
      })
    return () => {
      active = false
    }
  }, [])

  const activityChart = useMemo(
    () => statsApi.buildActivityChartData(activityOrders, activityPeriod),
    [activityOrders, activityPeriod]
  )

  const periodTitles = {
    week: 'Lưu lượng mượn và trả sách theo tuần',
    month: 'Lưu lượng mượn và trả sách theo tháng',
    year: 'Lưu lượng mượn và trả sách theo năm',
  }

  /* Cấu hình dữ liệu cho biểu đồ cột mượn trả sách */
  const barChartData = {
    labels: activityChart.labels,
    datasets: [
      {
        label: 'Sách mượn',
        data: activityChart.borrowed,
        backgroundColor: '#2563eb',
        borderRadius: 6,
      },
      {
        label: 'Sách trả',
        data: activityChart.returned,
        backgroundColor: '#93c5fd',
        borderRadius: 6,
      },
    ],
  }

  const barChartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top',
        labels: {
          boxWidth: 12,
          font: { size: 11 },
        },
      },
    },
    scales: {
      y: {
        beginAtZero: true,
        ticks: { precision: 0, font: { size: 10 } },
        grid: { color: '#f3f4f6' },
      },
      x: {
        ticks: { autoSkip: true, maxRotation: 0, font: { size: 10 } },
        grid: { display: false },
      },
    },
  }

  /* Cấu hình dữ liệu cho biểu đồ tròn phân bổ thể loại sách */
  const doughnutChartData = {
    labels: categoryShare?.labels?.length ? categoryShare.labels : ['Chưa có dữ liệu'],
    datasets: [
      {
        data: categoryShare?.datasets?.length ? categoryShare.datasets : [0],
        backgroundColor: ['#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#64748b'],
        borderWidth: 2,
        borderColor: '#ffffff',
      },
    ],
  }

  const doughnutChartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'bottom',
        labels: {
          boxWidth: 10,
          font: { size: 10 },
          padding: 12,
        },
      },
    },
    cutout: '65%',
  }

  if (loading) {
    return <div className="route-loading">Đang tải dữ liệu tổng quan...</div>
  }

  return (
    <div className="dashboard-container">
      {/* 4 thẻ thống kê KPI tổng quan */}
      <section className="metric-grid" aria-label="Các chỉ số thư viện">
        <MetricCard
          title="Tổng đầu sách"
          value={metrics?.totalBooks?.value ?? '0'}
          change={metrics?.totalBooks?.change ?? '0 đầu sách'}
          changeLabel={metrics?.totalBooks?.changeLabel ?? '· Nhấn để mở kho sách'}
          icon={BookOpen}
          color="blue"
          onClick={() => navigate('/inventory')}
        />
        <MetricCard
          title="Đơn mới chờ soạn"
          value={metrics?.pendingOrders?.value ?? '0 đơn'}
          change={metrics?.pendingOrders?.change ?? ''}
          changeLabel={metrics?.pendingOrders?.changeLabel ?? '· Nhấn để soạn sách'}
          icon={ClipboardList}
          color="orange"
          onClick={() => navigate('/orders', { state: { focusStage: 'PENDING' } })}
        />
        <MetricCard
          title="Sách đang mượn"
          value={metrics?.activeBorrows?.value ?? '0 cuốn'}
          change={metrics?.activeBorrows?.change ?? ''}
          changeLabel={metrics?.activeBorrows?.changeLabel ?? '· tổng sách đang mượn'}
          icon={CheckCircle2}
          color="green"
        />
        <MetricCard
          title="Sách quá hạn"
          value={metrics?.overdueOrders?.value ?? '0 cuốn'}
          change={metrics?.overdueOrders?.change ?? ''}
          changeLabel={metrics?.overdueOrders?.changeLabel ?? '· sách đang quá hạn'}
          icon={AlertCircle}
          color="violet"
        />
      </section>

      {chatFeedbackMetrics && (
        <section
          className="panel"
          style={{ marginTop: '16px' }}
          aria-label="Chất lượng chatbot"
        >
          <div className="panel__header">
            <div>
              <h2>Phản hồi chatbot</h2>
              <p>Tổng hợp 30 ngày gần nhất · Không lưu nội dung câu hỏi</p>
            </div>
          </div>
          <div className="metric-grid">
            <MetricCard
              title="Lượt đánh giá"
              value={Number(chatFeedbackMetrics.totalVotes || 0).toLocaleString('vi-VN')}
              change="Chatbot Thủ thư số"
              changeLabel="· phản hồi đã ghi nhận"
              icon={ClipboardList}
              color="blue"
            />
            <MetricCard
              title="Hữu ích"
              value={`${Number(chatFeedbackMetrics.helpfulRatePercent || 0).toLocaleString('vi-VN')}%`}
              change={`${Number(chatFeedbackMetrics.helpfulVotes || 0).toLocaleString('vi-VN')} lượt`}
              changeLabel="· đánh giá tích cực"
              icon={CheckCircle2}
              color="green"
            />
            <MetricCard
              title="Chưa hữu ích"
              value={Number(chatFeedbackMetrics.notHelpfulVotes || 0).toLocaleString('vi-VN')}
              change="Cần cải thiện"
              changeLabel="· đánh giá tiêu cực"
              icon={AlertCircle}
              color="violet"
            />
          </div>
        </section>
      )}

      {/* Khu vực 2 biểu đồ Chart.js */}
      <section className="dashboard-grid" style={{ marginTop: '16px' }} aria-label="Biểu đồ thống kê">
        <div className="panel">
          <div className="panel__header" style={{ flexWrap: 'wrap', gap: '10px' }}>
            <div>
              <h2>{periodTitles[activityPeriod]}</h2>
              <p>{activityChart.rangeLabel}</p>
            </div>
            <div className="view-switch" role="group" aria-label="Bộ lọc thời gian biểu đồ">
              {[
                { id: 'week', label: 'Tuần' },
                { id: 'month', label: 'Tháng' },
                { id: 'year', label: 'Năm' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`view-switch__btn ${activityPeriod === opt.id ? 'view-switch__btn--active' : ''}`}
                  onClick={() => setActivityPeriod(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="chart">
            <Bar data={barChartData} options={barChartOptions} />
          </div>
        </div>

        <div className="panel">
          <div className="panel__header">
            <div>
              <h2>Phân bổ thể loại tài liệu</h2>
              <p>Tỷ lệ tài liệu được mượn nhiều nhất tại thư viện UTH</p>
            </div>
          </div>
          <div className="chart chart--compact">
            <Doughnut data={doughnutChartData} options={doughnutChartOptions} />
          </div>
        </div>
      </section>

      {/* Bảng danh sách đơn mượn cần tiếp nhận & xử lý */}
      <section className="panel" style={{ marginTop: '16px' }} aria-label="Đơn mượn cần xử lý">
        <div className="panel__header">
          <div>
            <h2>Đơn mượn cần tiếp nhận & chuẩn bị sách</h2>
            <p>Danh sách các đơn mượn mới đang chờ thủ thư gom sách từ kệ</p>
          </div>
          <Link to="/orders" className="text-button" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            Xem toàn bộ <ArrowRight size={14} />
          </Link>
        </div>

        <div className="table-wrap">
          <table className="order-list-table" style={{ width: '100%', tableLayout: 'fixed' }}>
            <thead>
              <tr>
                <th style={{ width: '16%' }}>MÃ ĐƠN</th>
                <th style={{ width: '18%' }}>SINH VIÊN</th>
                <th style={{ width: '34%' }}>TÀI LIỆU</th>
                <th style={{ width: '19%' }}>KHUNG GIỜ NHẬN</th>
                <th style={{ width: '13%', textAlign: 'center' }}>TRẠNG THÁI</th>
              </tr>
            </thead>
            <tbody>
              {recentOrders.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>
                    Hiện tại chưa có đơn mượn nào cần soạn.
                  </td>
                </tr>
              ) : (
                recentOrders.map((order) => (
                  <tr key={order.id}>
                    <td style={{ whiteSpace: 'nowrap' }}><strong>{order.id}</strong></td>
                    <td>{order.student}</td>
                    <td title={order.bookTitle} style={{ wordBreak: 'break-word', lineHeight: 1.45 }}>
                      {order.bookTitle}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, color: '#0f172a' }}>
                        {order.pickupDate || 'Trong ngày'}
                      </div>
                      {order.pickupShift && (
                        <div style={{ fontSize: '11px', color: '#b45309', marginTop: '2px', fontWeight: 600 }}>
                          {order.pickupShift}
                        </div>
                      )}
                    </td>
                    <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                      <span className={`status ${order.statusClass}`}>
                        {order.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
