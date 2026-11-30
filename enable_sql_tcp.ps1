# Script bat giao thuc TCP/IP tren SQL Server (SQLEXPRESS) de Spring Boot ket noi thanh cong
# Can chay file nay voi quyen Administrator (Run as Administrator)

Write-Host "Dang bat giao thuc TCP/IP tren SQL Server (SQLEXPRESS)..." -ForegroundColor Cyan

try {
    # 1. Kich hoat TCP/IP
    Set-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\MSSQL17.SQLEXPRESS\MSSQLServer\SuperSocketNetLib\Tcp' -Name Enabled -Value 1 -ErrorAction Stop

    # 2. Cau hinh cong 1433 tren IPAll
    Set-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\MSSQL17.SQLEXPRESS\MSSQLServer\SuperSocketNetLib\Tcp\IPAll' -Name TcpPort -Value '1433' -ErrorAction Stop
    Set-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\MSSQL17.SQLEXPRESS\MSSQLServer\SuperSocketNetLib\Tcp\IPAll' -Name TcpDynamicPorts -Value '' -ErrorAction Stop

    # 3. Khoi dong lai dich vu SQL Server
    Write-Host "Dang khoi dong lai dich vu MSSQL SQLEXPRESS..." -ForegroundColor Yellow
    Restart-Service -Name 'MSSQL$SQLEXPRESS' -Force -ErrorAction Stop

    # 4. Bat SQL Server Browser
    Set-Service -Name 'SQLBrowser' -StartupType Automatic -ErrorAction SilentlyContinue
    Start-Service -Name 'SQLBrowser' -ErrorAction SilentlyContinue

    Write-Host "Thanh cong! Da kich hoat TCP/IP cong 1433 va khoi dong lai SQL Server." -ForegroundColor Green
    Write-Host "Bay gio ban co the chay Backend Spring Boot ma khong con bi loi ket noi." -ForegroundColor Green
} catch {
    Write-Host "Loi khi cau hinh: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host "Vui long click chuot phai vao file nay va chon 'Run with PowerShell' hoac chay bang quyen Administrator." -ForegroundColor Red
}

Read-Host -Prompt "Nhan Enter de thoat..."
