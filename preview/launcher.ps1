param([ValidateSet('install','start','update','stop')]$Action)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$root=Join-Path $env:LOCALAPPDATA 'FreightOSPreview'
$bin="$root\launcher"
$guard=[Threading.Mutex]::new($false,'Local\FreightOSPreviewLauncher')
if(!$guard.WaitOne(0)){[Windows.Forms.MessageBox]::Show('Freight OS işlemi zaten devam ediyor.');exit}
try{
    New-Item -ItemType Directory -Force $bin | Out-Null
    if($PSScriptRoot -ne $bin){
        foreach($file in 'launcher.ps1','bootstrap.ps1','freight.ico','worker.cjs'){
            Copy-Item -LiteralPath "$PSScriptRoot\$file" -Destination $bin -Force
        }
    }
    $form=[Windows.Forms.Form]::new()
    $form.Text='Freight OS  /  Preview'
    $form.Icon=[Drawing.Icon]::new("$bin\freight.ico")
    $form.StartPosition='CenterScreen'
    $form.FormBorderStyle='FixedDialog'
    $form.MaximizeBox=$false
    $form.ControlBox=$false
    $form.ClientSize=[Drawing.Size]::new(610,345)
    $form.BackColor=[Drawing.ColorTranslator]::FromHtml('#10141b')
    function New-Text($top,$size,$height,$color,$caption){
        $label=[Windows.Forms.Label]::new()
        $label.SetBounds(30,$top,550,$height)
        $label.Font=[Drawing.Font]::new('Segoe UI',$size)
        $label.ForeColor=[Drawing.ColorTranslator]::FromHtml($color)
        $label.Text=$caption
        $form.Controls.Add($label)
        return $label
    }
    $title=New-Text 20 18 42 '#51ecac' 'Freight OS    /    Preview'
    $headline=New-Text 76 13 56 '#ffffff' 'Hazırlanıyor…'
    $bar=[Windows.Forms.ProgressBar]::new()
    $bar.SetBounds(30,136,550,5)
    $bar.Style='Marquee'
    $form.Controls.Add($bar)
    $info=New-Text 163 10 108 '#c4cfdd' ''
    $btn=[Windows.Forms.Button]::new()
    $btn.SetBounds(433,286,147,36)
    $btn.BackColor=[Drawing.Color]::White
    $btn.Text='Tamam'
    $btn.Enabled=$false
    $btn.Add_Click({$form.Close()})
    $form.Controls.Add($btn)
    $form.Show()
    $proc=Start-Process powershell.exe -WindowStyle Hidden -PassThru -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$bin\bootstrap.ps1`" $Action `"$root`""
    do{
        [Windows.Forms.Application]::DoEvents()
        Start-Sleep -Milliseconds 125
        try{
            $lines=[IO.File]::ReadAllLines("$root\status.txt")
            $headline.Text=$lines[0]
            $info.Text=($lines | Select-Object -Skip 1) -join [Environment]::NewLine
        }catch{}
    }while(!$proc.HasExited)
    $bar.Style='Continuous'
    $btn.Enabled=$true
    if($proc.ExitCode -eq 0){
        $bar.Value=100
        if($Action -ne 'stop'){
            $shell=New-Object -ComObject WScript.Shell
            foreach($pair in @(@('Freight OS','start'),@('Freight OS — Güncelle ve Aç','update'),@('Freight OS — Kapat','stop'))){
                $link=$shell.CreateShortcut([IO.Path]::Combine([Environment]::GetFolderPath('Desktop'),$pair[0]+'.lnk'))
                $link.TargetPath="$PSHOME\powershell.exe"
                $link.Arguments='-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$bin+'\launcher.ps1" '+$pair[1]
                $link.IconLocation="$bin\freight.ico"
                $link.Save()
            }
            $login=[Windows.Forms.Button]::new()
            $login.SetBounds(30,286,230,36)
            $login.BackColor=[Drawing.Color]::White
            $login.Text='İlk giriş parolasını göster'
            $login.Add_Click({
                $dialog=[Windows.Forms.Form]::new()
                $dialog.Text='İlk giriş • Kişisel parolalarınızı paylaşmayın'
                $dialog.StartPosition='CenterParent'
                $dialog.ClientSize=[Drawing.Size]::new(445,135)
                $list=[Windows.Forms.ComboBox]::new()
                $list.DropDownStyle='DropDownList'
                $list.SetBounds(18,15,410,32)
                $list.Items.AddRange([object[]]@('owner@north.example.test','admin@north.example.test','dispatch@north.example.test','viewer@north.example.test','owner@south.example.test'))
                $field=[Windows.Forms.TextBox]::new()
                $field.SetBounds(18,53,410,30)
                $field.ReadOnly=$true
                $keys='DEV_SEED_PASSWORD','ADMIN_PASSWORD','DISPATCH_PASSWORD','VIEWER_PASSWORD','SOUTH_PASSWORD'
                $list.Add_SelectedIndexChanged({
                    $key=$keys[$list.SelectedIndex]
                    $line=[IO.File]::ReadAllLines("$root\.env") | Where-Object { $_.StartsWith("$key=") } | Select-Object -First 1
                    $field.Text=($line -split '=',2)[1]
                })
                $list.SelectedIndex=0
                $copy=[Windows.Forms.Button]::new()
                $copy.SetBounds(220,88,208,32)
                $copy.Text='Parolayı kopyala'
                $copy.Add_Click({if($field.Text){[Windows.Forms.Clipboard]::SetText($field.Text);$copy.Text='Kopyalandı'}})
                $dialog.Controls.AddRange(@($list,$field,$copy))
                $null=$dialog.ShowDialog($form)
                $dialog.Dispose()
            })
            $form.Controls.Add($login)
            Start-Process 'http://localhost:3000'
        }
    }else{
        $headline.ForeColor=[Drawing.Color]::Orange
        $info.Text+="  $root\preview.log"
    }
    while($form.Visible){[Windows.Forms.Application]::DoEvents();Start-Sleep -Milliseconds 100}
} catch {[Windows.Forms.MessageBox]::Show($_.Exception.Message,'Freight OS')}
finally{$guard.ReleaseMutex();$guard.Dispose()}
