rem Bat TCP/IP cong 1433 cho SQL Server SQLEXPRESS voi quyen Administrator
powershell -Command "Start-Process powershell -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%~dp0enable_sql_tcp.ps1\"' -Verb RunAs"
