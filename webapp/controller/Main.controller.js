sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "sap/ui/core/Fragment"
], function (Controller, JSONModel, MessageToast, MessageBox, Fragment) {
    "use strict";

    return Controller.extend("deudoresapp.deudorescpi.controller.Main", {

        onInit: function () {
            this._selectedCsvFile = null;
            this._searchQuery = "";

            this.getView().setModel(new JSONModel({
                allItems: [],
                items: [],
                topDeudores: [],
                paginacion: {
                    pageSize: 20,
                    mostrados: 0,
                    totalFiltrados: 0,
                    puedeMostrarMas: false,
                    textoBoton: "Mostrar 20 más"
                },
                resumen: {
                    total: 0,
                    totalDebe: "0.00",
                    totalCredito: "0.00",
                    saldo: "0.00",
                    importados: 0,
                    activos: 0,
                    porcentajeDebe: 0,
                    porcentajeCredito: 0,
                    textoDebe: "0%",
                    textoCredito: "0%"
                }
            }), "deudores");

            this.getView().setModel(new JSONModel({
                busy: false,
                importando: false,
                archivoNombre: "Ningún CSV seleccionado",
                porcentaje: 0,
                textoProgreso: "0 de 0 (0%)",
                total: 0,
                procesados: 0,
                correctos: 0,
                errores: 0,
                estado: "Listo",
                tiempoTexto: "Tiempo: 0.00 s"
            }), "ui");

            this.onListar();
        },

        // ============================================================
        // LISTAR DIRECTO: Fiori -> API Management -> Cloud Connector -> MiniSAP
        // ============================================================
        onListar: async function () {
            var oUi = this.getView().getModel("ui");

            oUi.setProperty("/busy", true);
            oUi.setProperty("/estado", "Listando datos desde API Management directo...");

            var xmlBody =
                '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
                'xmlns:urn="urn:sap-com:document:sap:rfc:functions">' +
                '<soapenv:Header/>' +
                '<soapenv:Body>' +
                '<urn:Z_RFC_LISTAR_DEUDORES>' +
                '<IV_MAX_ROWS>200</IV_MAX_ROWS>' +
                '<ET_DEUDORES/>' +
                '</urn:Z_RFC_LISTAR_DEUDORES>' +
                '</soapenv:Body>' +
                '</soapenv:Envelope>';

            try {
                var res = await fetch("/apim-listar-direct", {
                    method: "POST",
                    headers: { "Content-Type": "text/xml" },
                    body: xmlBody
                });

                if (!res.ok) {
                    var errText = await res.text();
                    throw new Error("HTTP " + res.status + " - " + errText);
                }

                var texto = await res.text();
                var xml = new DOMParser().parseFromString(texto, "application/xml");

                var items = [];
                var nodos = xml.getElementsByTagName("item");

                for (var i = 0; i < nodos.length; i++) {
                    var fila = {};
                    var hijos = nodos[i].children;

                    for (var j = 0; j < hijos.length; j++) {
                        fila[hijos[j].tagName] = hijos[j].textContent;
                    }

                    items.push(fila);
                }

                var oDeudores = this.getView().getModel("deudores");

                oDeudores.setProperty("/allItems", items);
                this._searchQuery = "";

                this._aplicarPaginacionTabla(true);
                this._actualizarResumen(items);

                oUi.setProperty("/estado", "Listo. Registros listados: " + items.length);
                MessageToast.show(items.length + " registros cargados directo APIM");

            } catch (e) {
                oUi.setProperty("/estado", "Error al listar");
                MessageBox.error("Error al listar directo: " + e.message);
            } finally {
                oUi.setProperty("/busy", false);
            }
        },

        // ============================================================
        // CREAR DIRECTO
        // ============================================================
        onAbrirCrear: async function () {
            var oNuevo = new JSONModel({
                IV_ID_REGISTRO: "",
                IV_FISCPER: "2023001",
                IV_COMP_CODE: "1000",
                IV_DEBITOR: "",
                IV_GL_ACCOUNT: "0096010100",
                IV_DOC_CURRCY: "PEN",
                IV_LOC_CURRCY: "PEN",
                IV_DOC_DATE: "2026-06-02",
                IV_POSTNG_DATE: "2026-06-02",
                IV_NETDUEDATE: "2026-07-02",
                IV_DEBIT_LC: "0",
                IV_CREDIT_LC: "0",
                IV_DEBIT_DC: "0",
                IV_CREDIT_DC: "0",
                IV_ORIGEN: "FIORI",
                IV_ESTADO_REPLICA: "CREADO",
                IV_ACTIVO: "X"
            });

            this.getView().setModel(oNuevo, "nuevo");

            if (!this._dlgCrear) {
                this._dlgCrear = await Fragment.load({
                    id: this.getView().getId(),
                    name: "deudoresapp.deudorescpi.view.CrearDeudor",
                    controller: this
                });
                this.getView().addDependent(this._dlgCrear);
            }

            this._dlgCrear.open();
        },

        onCancelarCrear: function () {
            this._dlgCrear.close();
        },

        onConfirmarCrear: async function () {
            var d = this.getView().getModel("nuevo").getData();

            try {
                var resultado = await this._crearDeudorDirecto(d, 0);

                if (resultado.success) {
                    MessageToast.show(resultado.message || "Registro creado correctamente");
                    this._dlgCrear.close();
                    this.onListar();
                } else {
                    MessageBox.error(resultado.message || "No se pudo crear el registro");
                }

            } catch (e) {
                MessageBox.error("Error al crear directo: " + e.message);
            }
        },

        // ============================================================
        // IMPORTAR CSV DIRECTO
        // ============================================================
        onFileChange: function (oEvent) {
            var aFiles = oEvent.getParameter("files");
            var oUi = this.getView().getModel("ui");

            if (!aFiles || !aFiles.length) {
                this._selectedCsvFile = null;
                oUi.setProperty("/archivoNombre", "Ningún CSV seleccionado");
                oUi.setProperty("/estado", "No hay CSV seleccionado");
                oUi.setProperty("/porcentaje", 0);
                oUi.setProperty("/textoProgreso", "0 de 0 (0%)");
                oUi.setProperty("/tiempoTexto", "Tiempo: 0.00 s");
                return;
            }

            this._selectedCsvFile = aFiles[0];

            oUi.setProperty("/archivoNombre", "Archivo seleccionado: " + this._selectedCsvFile.name);
            oUi.setProperty("/estado", "CSV listo para importar");
            oUi.setProperty("/porcentaje", 0);
            oUi.setProperty("/textoProgreso", "0 de 0 (0%)");
            oUi.setProperty("/tiempoTexto", "Tiempo: 0.00 s");

            MessageToast.show("CSV seleccionado: " + this._selectedCsvFile.name);
        },

        onImportarCsv: async function () {
            var oUi = this.getView().getModel("ui");

            if (!this._selectedCsvFile) {
                MessageBox.warning("Primero selecciona un archivo CSV.");
                return;
            }

            try {
                var csvText = await this._readFileAsText(this._selectedCsvFile);
                var filas = this._parseCsv(csvText);

                if (!filas.length) {
                    MessageBox.warning("El CSV no tiene filas para importar.");
                    return;
                }

                var correctos = 0;
                var errores = [];
                var inicioImportacion = performance.now();

                oUi.setProperty("/importando", true);
                oUi.setProperty("/busy", false);
                oUi.setProperty("/porcentaje", 0);
                oUi.setProperty("/textoProgreso", "0 de " + filas.length + " (0%)");
                oUi.setProperty("/total", filas.length);
                oUi.setProperty("/procesados", 0);
                oUi.setProperty("/correctos", 0);
                oUi.setProperty("/errores", 0);
                oUi.setProperty("/tiempoTexto", "Tiempo: calculando...");
                oUi.setProperty("/estado", "Importando 0 de " + filas.length + " registros...");

                for (var i = 0; i < filas.length; i++) {
                    try {
                        var resultado = await this._crearDeudorDirecto(filas[i], i + 1);

                        if (resultado.success) {
                            correctos++;
                        } else {
                            errores.push("Fila " + (i + 1) + ": " + resultado.message);
                        }

                    } catch (e) {
                        errores.push("Fila " + (i + 1) + ": " + e.message);
                    }

                    this._setImportProgress(i + 1, filas.length, correctos, errores.length);

                    await new Promise(function (resolve) {
                        setTimeout(resolve, 60);
                    });
                }

                await this.onListar();

                var finImportacion = performance.now();
                var segundos = ((finImportacion - inicioImportacion) / 1000).toFixed(2);

                oUi.setProperty("/importando", false);
                oUi.setProperty("/porcentaje", 100);
                oUi.setProperty("/textoProgreso", filas.length + " de " + filas.length + " (100%)");
                oUi.setProperty("/tiempoTexto", "Tiempo total: " + segundos + " s");
                oUi.setProperty(
                    "/estado",
                    "Importación terminada. Correctos: " + correctos + " | Errores: " + errores.length
                );

                if (errores.length > 0) {
                    MessageBox.warning(
                        "Importación terminada.\nCorrectos: " + correctos +
                        "\nErrores: " + errores.length +
                        "\nTiempo total: " + segundos + " s" +
                        "\n\nPrimeros errores:\n" + errores.slice(0, 5).join("\n")
                    );
                } else {
                    MessageBox.success(
                        "Importación terminada.\nCorrectos: " + correctos +
                        "\nErrores: 0" +
                        "\nTiempo total: " + segundos + " s"
                    );
                }

            } catch (e) {
                oUi.setProperty("/estado", "Error al importar CSV");
                MessageBox.error("Error al importar CSV: " + e.message);
            } finally {
                oUi.setProperty("/importando", false);
            }
        },

        _crearDeudorDirecto: async function (row, index) {
            var idRegistro = this._val(row, "ID_REGISTRO") ||
                String(500000 + index).padStart(20, "0");

            var data = {
                IV_ID_REGISTRO: idRegistro,
                IV_FISCPER: this._val(row, "FISCPER") || "2023001",
                IV_COMP_CODE: this._val(row, "COMP_CODE") || "1000",
                IV_DEBITOR: this._val(row, "DEBITOR") || "",
                IV_GL_ACCOUNT: this._val(row, "GL_ACCOUNT") || "0096001000",
                IV_DOC_CURRCY: this._val(row, "DOC_CURRCY") || "PEN",
                IV_LOC_CURRCY: this._val(row, "LOC_CURRCY") || "PEN",
                IV_DOC_DATE: this._normalizarFechaSoap(this._val(row, "DOC_DATE")),
                IV_POSTNG_DATE: this._normalizarFechaSoap(this._val(row, "POSTNG_DATE")),
                IV_NETDUEDATE: this._normalizarFechaSoap(this._val(row, "NETDUEDATE")),
                IV_DEBIT_LC: this._num(this._val(row, "DEBIT_LC")),
                IV_CREDIT_LC: this._num(this._val(row, "CREDIT_LC")),
                IV_DEBIT_DC: this._num(this._val(row, "DEBIT_DC") || this._val(row, "DEBIT_LC")),
                IV_CREDIT_DC: this._num(this._val(row, "CREDIT_DC") || this._val(row, "CREDIT_LC")),
                IV_ORIGEN: this._val(row, "ORIGEN") || "CSV",
                IV_ESTADO_REPLICA: this._val(row, "ESTADO_REPLICA") || "IMPORTADO",
                IV_ACTIVO: this._val(row, "ACTIVO") || "X"
            };

            var xmlBody =
                '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
                'xmlns:urn="urn:sap-com:document:sap:rfc:functions">' +
                '<soapenv:Header/>' +
                '<soapenv:Body>' +
                '<urn:Z_RFC_CREAR_DEUDOR>' +
                '<IV_ID_REGISTRO>' + this._xml(data.IV_ID_REGISTRO) + '</IV_ID_REGISTRO>' +
                '<IV_FISCPER>' + this._xml(data.IV_FISCPER) + '</IV_FISCPER>' +
                '<IV_COMP_CODE>' + this._xml(data.IV_COMP_CODE) + '</IV_COMP_CODE>' +
                '<IV_DEBITOR>' + this._xml(data.IV_DEBITOR) + '</IV_DEBITOR>' +
                '<IV_GL_ACCOUNT>' + this._xml(data.IV_GL_ACCOUNT) + '</IV_GL_ACCOUNT>' +
                '<IV_DOC_CURRCY>' + this._xml(data.IV_DOC_CURRCY) + '</IV_DOC_CURRCY>' +
                '<IV_LOC_CURRCY>' + this._xml(data.IV_LOC_CURRCY) + '</IV_LOC_CURRCY>' +
                '<IV_DOC_DATE>' + this._xml(data.IV_DOC_DATE) + '</IV_DOC_DATE>' +
                '<IV_POSTNG_DATE>' + this._xml(data.IV_POSTNG_DATE) + '</IV_POSTNG_DATE>' +
                '<IV_NETDUEDATE>' + this._xml(data.IV_NETDUEDATE) + '</IV_NETDUEDATE>' +
                '<IV_DEBIT_LC>' + this._xml(data.IV_DEBIT_LC) + '</IV_DEBIT_LC>' +
                '<IV_CREDIT_LC>' + this._xml(data.IV_CREDIT_LC) + '</IV_CREDIT_LC>' +
                '<IV_DEBIT_DC>' + this._xml(data.IV_DEBIT_DC) + '</IV_DEBIT_DC>' +
                '<IV_CREDIT_DC>' + this._xml(data.IV_CREDIT_DC) + '</IV_CREDIT_DC>' +
                '<IV_ORIGEN>' + this._xml(data.IV_ORIGEN) + '</IV_ORIGEN>' +
                '<IV_ESTADO_REPLICA>' + this._xml(data.IV_ESTADO_REPLICA) + '</IV_ESTADO_REPLICA>' +
                '<IV_ACTIVO>' + this._xml(data.IV_ACTIVO) + '</IV_ACTIVO>' +
                '</urn:Z_RFC_CREAR_DEUDOR>' +
                '</soapenv:Body>' +
                '</soapenv:Envelope>';

            var res = await fetch("/apim-crear-direct", {
                method: "POST",
                headers: { "Content-Type": "text/xml" },
                body: xmlBody
            });

            var texto = await res.text();

            if (!res.ok) {
                throw new Error("HTTP " + res.status + " - " + texto);
            }

            var xml = new DOMParser().parseFromString(texto, "application/xml");
            var success = this._getFirstText(xml, "EV_SUCCESS");
            var message = this._getFirstText(xml, "EV_MESSAGE");

            return {
                success: success === "X" || success === "S",
                message: message || "Sin mensaje"
            };
        },

        // ============================================================
        // EDITAR: se mantiene como lo tenías por CPI
        // ============================================================
        onAbrirEditar: async function () {
            var oTabla = this.byId("tablaDeudores");
            var oItem = oTabla.getSelectedItem();

            if (!oItem) {
                MessageToast.show("Selecciona un deudor de la tabla primero");
                return;
            }

            var oDeudor = oItem.getBindingContext("deudores").getObject();
            this.getView().setModel(new JSONModel(Object.assign({}, oDeudor)), "editar");

            if (!this._dlgEditar) {
                this._dlgEditar = await Fragment.load({
                    id: this.getView().getId(),
                    name: "deudoresapp.deudorescpi.view.EditarDeudor",
                    controller: this
                });
                this.getView().addDependent(this._dlgEditar);
            }

            this._dlgEditar.open();
        },

        onCancelarEditar: function () {
            this._dlgEditar.close();
        },

        onConfirmarEditar: async function () {
            var d = this.getView().getModel("editar").getData();

            function esc(v) {
                return String(v == null ? "" : v)
                    .replace(/&/g, "&amp;")
                    .replace(/</g, "&lt;")
                    .replace(/>/g, "&gt;");
            }

            var campos = "";

            Object.keys(d).forEach(function (k) {
                campos += "<" + k + ">" + esc(d[k]) + "</" + k + ">";
            });

            var xmlBody =
                '<urn:Z_RFC_ACTUALIZAR_DEUDOR xmlns:urn="urn:sap-com:document:sap:rfc:functions">' +
                '<IS_DEUDOR>' + campos + '</IS_DEUDOR>' +
                '</urn:Z_RFC_ACTUALIZAR_DEUDOR>';

            try {
                var res = await fetch("/backend/actualizar-deudor", {
                    method: "POST",
                    headers: { "Content-Type": "application/xml" },
                    body: xmlBody
                });

                if (!res.ok) {
                    throw new Error("HTTP " + res.status);
                }

                var texto = await res.text();
                var xml = new DOMParser().parseFromString(texto, "application/xml");
                var nodoSuccess = xml.getElementsByTagName("EV_SUCCESS")[0];
                var nodoMessage = xml.getElementsByTagName("EV_MESSAGE")[0];
                var success = nodoSuccess ? nodoSuccess.textContent : "";
                var message = nodoMessage ? nodoMessage.textContent : "Sin mensaje";

                if (success === "S" || success === "X") {
                    MessageToast.show(message);
                    this._dlgEditar.close();
                    this.onListar();
                } else {
                    MessageBox.error(message);
                }

            } catch (e) {
                MessageBox.error("Error al actualizar: " + e.message);
            }
        },

        // ============================================================
        // BUSCADOR Y PAGINACIÓN MANUAL DE TABLA
        // ============================================================
        onBuscarDeudores: function (oEvent) {
            this._searchQuery = oEvent.getParameter("newValue") || oEvent.getParameter("query") || "";
            this._aplicarPaginacionTabla(true);
        },

        onMostrarMas: function () {
            this._aplicarPaginacionTabla(false);
        },

        _aplicarPaginacionTabla: function (reiniciar) {
            var oModel = this.getView().getModel("deudores");
            var allItems = oModel.getProperty("/allItems") || [];
            var pageSize = oModel.getProperty("/paginacion/pageSize") || 20;
            var query = String(this._searchQuery || "").trim().toLowerCase();

            var filtrados = allItems.filter(function (item) {
                if (!query) {
                    return true;
                }

                var texto = [
                    item.ID_REGISTRO,
                    item.COMP_CODE,
                    item.DEBITOR,
                    item.GL_ACCOUNT,
                    item.ORIGEN,
                    item.ESTADO_REPLICA,
                    item.ACTIVO
                ].join(" ").toLowerCase();

                return texto.indexOf(query) !== -1;
            });

            var actuales = reiniciar ? 0 : (oModel.getProperty("/items") || []).length;
            var nuevoLimite = reiniciar ? pageSize : actuales + pageSize;
            var visibles = filtrados.slice(0, nuevoLimite);
            var puedeMostrarMas = visibles.length < filtrados.length;

            oModel.setProperty("/items", visibles);
            oModel.setProperty("/paginacion/mostrados", visibles.length);
            oModel.setProperty("/paginacion/totalFiltrados", filtrados.length);
            oModel.setProperty("/paginacion/puedeMostrarMas", puedeMostrarMas);
            oModel.setProperty(
                "/paginacion/textoBoton",
                "Mostrar 20 más (" + visibles.length + " de " + filtrados.length + ")"
            );
        },

        // ============================================================
        // HELPERS NUEVOS: PROGRESO Y RESUMEN
        // ============================================================
        _setImportProgress: function (procesados, total, correctos, errores) {
            var porcentaje = total > 0 ? Math.round((procesados / total) * 100) : 0;
            var oUi = this.getView().getModel("ui");

            oUi.setProperty("/procesados", procesados);
            oUi.setProperty("/correctos", correctos);
            oUi.setProperty("/errores", errores);
            oUi.setProperty("/porcentaje", porcentaje);
            oUi.setProperty("/textoProgreso", procesados + " de " + total + " (" + porcentaje + "%)");
            oUi.setProperty(
                "/estado",
                "Importando " + procesados + " de " + total +
                " | Correctos: " + correctos +
                " | Errores: " + errores
            );
        },

        _actualizarResumen: function (items) {
            var totalDebe = 0;
            var totalCredito = 0;
            var importados = 0;
            var activos = 0;
            var mapaDeudores = {};

            items = items || [];

            for (var i = 0; i < items.length; i++) {
                var debe = this._toNumber(items[i].DEBIT_LC);
                var credito = this._toNumber(items[i].CREDIT_LC);
                var deudor = items[i].DEBITOR || "SIN DEUDOR";

                totalDebe += debe;
                totalCredito += credito;

                if (!mapaDeudores[deudor]) {
                    mapaDeudores[deudor] = {
                        DEBITOR: deudor,
                        COMP_CODE: items[i].COMP_CODE || "",
                        totalDebe: 0,
                        totalCredito: 0,
                        saldo: 0,
                        porcentaje: 0,
                        textoPorcentaje: "0%",
                        totalDebeTexto: "0.00",
                        saldoTexto: "0.00"
                    };
                }

                mapaDeudores[deudor].totalDebe += debe;
                mapaDeudores[deudor].totalCredito += credito;
                mapaDeudores[deudor].saldo =
                    mapaDeudores[deudor].totalDebe - mapaDeudores[deudor].totalCredito;

                if (items[i].ORIGEN === "CSV") {
                    importados++;
                }

                if (items[i].ACTIVO === "X") {
                    activos++;
                }
            }

            var saldo = totalDebe - totalCredito;
            var base = Math.abs(totalDebe) + Math.abs(totalCredito);

            var porcentajeDebe = base > 0 ? Math.round((Math.abs(totalDebe) / base) * 100) : 0;
            var porcentajeCredito = base > 0 ? Math.round((Math.abs(totalCredito) / base) * 100) : 0;

            var topDeudores = Object.keys(mapaDeudores).map(function (k) {
                return mapaDeudores[k];
            });

            topDeudores.sort(function (a, b) {
                return b.totalDebe - a.totalDebe;
            });

            topDeudores = topDeudores.slice(0, 10);

            var maxDebe = topDeudores.length > 0 ? topDeudores[0].totalDebe : 0;

            for (var j = 0; j < topDeudores.length; j++) {
                var porcentaje = maxDebe > 0
                    ? Math.round((topDeudores[j].totalDebe / maxDebe) * 100)
                    : 0;

                topDeudores[j].porcentaje = porcentaje;
                topDeudores[j].textoPorcentaje = porcentaje + "%";
                topDeudores[j].totalDebeTexto = this._formatNumber(topDeudores[j].totalDebe);
                topDeudores[j].saldoTexto = this._formatNumber(topDeudores[j].saldo);
            }

            this.getView().getModel("deudores").setProperty("/resumen", {
                total: items.length,
                totalDebe: this._formatNumber(totalDebe),
                totalCredito: this._formatNumber(totalCredito),
                saldo: this._formatNumber(saldo),
                importados: importados,
                activos: activos,
                porcentajeDebe: porcentajeDebe,
                porcentajeCredito: porcentajeCredito,
                textoDebe: porcentajeDebe + "%",
                textoCredito: porcentajeCredito + "%"
            });

            this.getView().getModel("deudores").setProperty("/topDeudores", topDeudores);
        },

        _toNumber: function (value) {
            if (value === undefined || value === null || value === "") {
                return 0;
            }

            var s = String(value).trim().replace(/\s/g, "");

            if (s.indexOf(",") >= 0 && s.indexOf(".") < 0) {
                s = s.replace(",", ".");
            } else if (s.indexOf(",") >= 0 && s.indexOf(".") >= 0) {
                s = s.replace(/,/g, "");
            }

            var n = parseFloat(s);
            return isNaN(n) ? 0 : n;
        },

        _formatNumber: function (value) {
            return Number(value || 0).toLocaleString("es-PE", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            });
        },

        // ============================================================
        // HELPERS ORIGINALES
        // ============================================================
        _readFileAsText: function (file) {
            return new Promise(function (resolve, reject) {
                var reader = new FileReader();

                reader.onload = function (e) {
                    resolve(e.target.result);
                };

                reader.onerror = function () {
                    reject(new Error("No se pudo leer el archivo CSV."));
                };

                reader.readAsText(file, "UTF-8");
            });
        },

        _parseCsv: function (csvText) {
            var lines = csvText
                .replace(/\r/g, "")
                .split("\n")
                .map(function (line) {
                    return line.trim();
                })
                .filter(function (line) {
                    return line.length > 0;
                });

            if (lines.length < 2) {
                return [];
            }

            var delimiter = lines[0].indexOf(";") >= 0 && lines[0].indexOf(",") === -1 ? ";" : ",";

            var headers = this._parseCsvLine(lines[0], delimiter)
                .map(function (h) {
                    return h.trim().toUpperCase();
                });

            var result = [];

            for (var i = 1; i < lines.length; i++) {
                var values = this._parseCsvLine(lines[i], delimiter);
                var obj = {};

                for (var j = 0; j < headers.length; j++) {
                    obj[headers[j]] = values[j] ? values[j].trim() : "";
                }

                result.push(obj);
            }

            return result;
        },

        _parseCsvLine: function (line, delimiter) {
            var result = [];
            var current = "";
            var inQuotes = false;

            for (var i = 0; i < line.length; i++) {
                var char = line[i];

                if (char === '"') {
                    inQuotes = !inQuotes;
                } else if (char === delimiter && !inQuotes) {
                    result.push(current);
                    current = "";
                } else {
                    current += char;
                }
            }

            result.push(current);
            return result;
        },

        _val: function (row, key) {
            return row["IV_" + key] || row[key] || "";
        },

        _normalizarFechaSoap: function (value) {
            if (!value) {
                return "";
            }

            var v = String(value).trim();

            if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
                return v;
            }

            if (/^\d{8}$/.test(v)) {
                return v.substring(0, 4) + "-" + v.substring(4, 6) + "-" + v.substring(6, 8);
            }

            if (/^\d{2}\.\d{2}\.\d{4}$/.test(v)) {
                var p = v.split(".");
                return p[2] + "-" + p[1] + "-" + p[0];
            }

            return v;
        },

        _num: function (value) {
            if (value === undefined || value === null || value === "") {
                return "0.00";
            }

            return String(value).replace(",", ".");
        },

        _xml: function (value) {
            return String(value === undefined || value === null ? "" : value)
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/"/g, "&quot;")
                .replace(/'/g, "&apos;");
        },

        _getFirstText: function (xml, tagName) {
            var found = xml.getElementsByTagName(tagName);
            return found && found.length ? found[0].textContent : "";
        }

    });
});